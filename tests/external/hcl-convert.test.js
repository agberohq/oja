/**
 * tests/external/hcl-convert.test.js
 *
 * HCL ↔ JSON conversion, conservative formatting and error localisation,
 * exported by external/hcl.js (migrated from the Oja Studio HCL bundle,
 * _dev/oja-hcl-integration).
 *
 * The converter is token-driven: it must produce the documented
 * Terraform-flavoured shape, keep non-literal expressions as raw source, and
 * emit a path → source-span position map. Everything stays in the single
 * external/hcl.js file — people vendor that file on its own.
 */

import { describe, it, expect } from 'vitest';
import {
    hclToJson,
    jsonToHcl,
    formatHclText,
    escapeHclString,
    locateHclError,
    parseHCL,
    validateHCL,
} from '../../external/hcl.js';

const tf = [
    'variable "instance_type" {',
    '  type    = string',
    '  default = "t3.micro"',
    '}',
    '',
    'locals {',
    '  env = "production"',
    '}',
    '',
    'resource "aws_instance" "web" {',
    '  ami           = "ami-1"   # comment',
    '  count         = 2',
    '  monitor       = true',
    '  note          = null',
    '  script        = <<EOT',
    'line1',
    'line2',
    'EOT',
    '  expr          = var.ami_id',
    '  tags          = merge(a, { Name = "x" })',
    '',
    '  root_block_device {',
    '    volume_size = 20',
    '  }',
    '}',
].join('\n');

describe('hclToJson', () => {
    const conv = hclToJson(tf);

    it('nests block labels and keeps literal types', () => {
        expect(conv.ok).toBe(true);
        expect(Object.keys(conv.value.resource)).toEqual(['aws_instance']);
        expect(conv.value.resource.aws_instance.web.count).toBe(2);
        expect([
            conv.value.resource.aws_instance.web.monitor,
            conv.value.resource.aws_instance.web.note,
        ]).toEqual([true, null]);
        expect(conv.value.variable.instance_type.type).toBe('string');
        expect(conv.value.locals.env).toBe('production');
    });

    it('decodes heredocs and nested blocks', () => {
        expect(conv.value.resource.aws_instance.web.script).toBe('line1\nline2');
        expect(conv.value.resource.aws_instance.web.root_block_device.volume_size).toBe(20);
    });

    it('keeps non-literal expressions as raw source text', () => {
        // HCL is not statically evaluable — var.foo / merge(…) stay verbatim.
        expect(conv.value.resource.aws_instance.web.expr).toBe('var.ami_id');
        expect(conv.value.resource.aws_instance.web.tags).toBe('merge(a, { Name = "x" })');
    });

    it('maps paths to exact source spans', () => {
        expect(conv.positions.get('').start).toBe(0);
        expect(conv.positions.get('resource.aws_instance.web').start).toBe(tf.indexOf('resource'));
        expect(conv.positions.get('resource.aws_instance.web.count').start)
            .toBe(tf.indexOf('2', tf.indexOf('count')));
        expect(conv.positions.get('resource.aws_instance.web.count|k').start)
            .toBe(tf.indexOf('count'));
    });

    it('collapses repeated blocks into arrays at the deepest label level', () => {
        expect(hclToJson('check {\n  port = 80\n}\ncheck {\n  port = 443\n}').value.check)
            .toEqual([{ port: 80 }, { port: 443 }]);
        expect(hclToJson('svc "a" {\n n = 1\n}\nsvc "a" {\n n = 2\n}').value.svc.a)
            .toEqual([{ n: 1 }, { n: 2 }]);
    });

    it('handles quoted keys and <<- dedenting', () => {
        expect(hclToJson('meta = {\n  "my-key" = "v"\n}').value.meta['my-key']).toBe('v');
        expect(hclToJson('b {\n  s = <<-EOF\n    one\n      two\n    EOF\n}').value.b.s).toBe('one\n  two');
    });

    it('fails without throwing on invalid tokens', () => {
        const bad = hclToJson('a = `x`');
        expect(bad.ok).toBe(false);
        expect(bad.error.offset).toBe(4);
    });
});

describe('jsonToHcl', () => {
    const obj = {
        resource: { aws_instance: { web: { ami: 'a-1', count: 2, tags: { Name: 'w ${x}' } } } },
        flag: true,
        empty: {},
        list: [1, 2],
        items: [{ a: 1 }, { b: 2 }],
    };
    const gen = jsonToHcl(obj);

    it('emits HCL that the engine validates', () => {
        expect(validateHCL(gen)).toBeNull();
        expect(parseHCL(gen).success).toBe(true);
    });

    it('round-trips through hclToJson', () => {
        expect(hclToJson(gen).value).toEqual(obj);
    });

    it('escapes template openers and quotes', () => {
        expect(gen).toContain('$${x}');
        expect(escapeHclString('${a}%{b}"q"')).toBe('$${a}%%{b}\\"q\\"');
    });

    it('serialises scalar documents and honours indent', () => {
        expect(jsonToHcl('just a string').trim()).toBe('"just a string"');
        expect(jsonToHcl(null).trim()).toBe('null');
        expect(jsonToHcl(42).trim()).toBe('42');
        expect(jsonToHcl({ a: { b: 1 } })).toBe('a {\n  b = 1\n}\n');
        expect(jsonToHcl({ a: { b: 1 } }, 2)).toBe('a {\n  b = 1\n}\n');
    });
});

describe('formatHclText', () => {
    const messy = 'resource "a" "b" {\nx   =  1\ndeep {\n y = [ "p" , "q" ]\n}\n}\n# tail';

    it('re-indents while preserving values', () => {
        const fmt = formatHclText(messy);
        expect(fmt).not.toBeNull();
        expect(fmt.split('\n')[1]).toBe('  x   =  1');
        expect(hclToJson(fmt).value).toEqual(hclToJson(messy).value);
        expect(validateHCL(fmt)).toBeNull();
    });

    it('leaves heredoc bodies verbatim', () => {
        const fmt = formatHclText('b {\n  v = <<EOT\n  keep  this\nEOT\n}\n');
        expect(fmt).toContain('\n  keep  this\n');
    });

    it('accepts an indent unit and returns null for broken input', () => {
        expect(formatHclText('a {\nb = 1\n}', 4)).toBe('a {\n    b = 1\n}\n');
        expect(formatHclText('a = "unterminated')).toBeNull();
    });
});

describe('locateHclError', () => {
    it('turns a line:column message into an offset', () => {
        const src = 'resource "a" {\n  x = 1\n';
        const err = parseHCL(src).error;
        expect(locateHclError(src, err)).toMatchObject({
            offset: 13,
            line: 1,
            col: 14,
            reason: 'Unclosed {',
        });
    });

    it('humanises token names and strips the position suffix', () => {
        const src = 'a = }';
        expect(locateHclError(src, parseHCL(src).error)).toMatchObject({
            offset: 4,
            line: 1,
            col: 5,
            reason: 'Unexpected }',
        });
    });

    it('falls back to the faulty token when the message has no position', () => {
        expect(locateHclError('resource "a" {\n  x = 1\n', 'Unclosed LBRACE'))
            .toMatchObject({ offset: 13, line: 1, col: 14 });

        expect(locateHclError('a = `x`', 'Invalid'))
            .toMatchObject({ offset: 4, line: 1, col: 5 });
    });
});
