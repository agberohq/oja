/**
 * tests/external/hcl-tokenize.test.js
 *
 * The offset-exact HCL tokenizer exported by external/hcl.js (migrated from the
 * Oja Studio HCL bundle, _dev/oja-hcl-integration). It is the token stream
 * editors use for highlighting, squiggles, bracket matching and tree↔editor
 * sync, so the exact offsets and the STR/TMPL split are part of the contract.
 *
 * Everything must stay in the single external/hcl.js file — people vendor that
 * file on its own.
 */

import { describe, it, expect } from 'vitest';
import { T, tokenizeHcl, tokenizeHCL, sniffLanguage } from '../../external/hcl.js';

const doc = [
    '# fleet config',
    'resource "aws_instance" "web" {',
    '  ami = "ami-123"      # ubuntu',
    '  count = 2',
    '  tags = { Name = "w-${var.env}" }',
    '  script = <<EOT',
    'boot ${count.index}',
    'EOT',
    '}',
].join('\n');

const slice = (text, tok) => text.slice(tok.start, tok.end);

describe('HCL tokenizer', () => {
    const toks = tokenizeHcl(doc);

    it('classifies comments, block heads and labels', () => {
        expect(toks[0].type).toBe(T.CMT);
        expect(slice(doc, toks[0])).toBe('# fleet config');
        expect(toks[1].type).toBe(T.ID);
        expect(toks[1].type).toBe('id');
        expect(toks.slice(2, 4).map(t => t.type)).toEqual([T.STR, T.STR]);
        expect(slice(doc, toks[2])).toBe('"aws_instance"');
    });

    it('marks attribute keys, including object-constructor keys', () => {
        const keys = toks.filter(t => t.type === T.KEY).map(t => slice(doc, t));
        expect(keys).toEqual(['ami', 'count', 'tags', 'Name', 'script']);
        expect(tokenizeHcl('meta = { k: 1 }').filter(t => t.type === 'key').map(t => slice('meta = { k: 1 }', t)))
            .toEqual(['meta', 'k']);
    });

    it('splits interpolations out of strings', () => {
        const tmpl = toks.find(t => t.type === T.TMPL && slice(doc, t) === '${var.env}');
        expect(tmpl).toBeTruthy();
        expect(tokenizeHcl('a = "x${y}z"').map(t => t.type))
            .toEqual(['key', 'punct', 'str', 'tmpl', 'str']);
    });

    it('keeps offsets exact — every token slices back to source', () => {
        for (const t of toks) {
            expect(t.start).toBeGreaterThanOrEqual(0);
            expect(t.end).toBeGreaterThan(t.start);
            expect(t.end).toBeLessThanOrEqual(doc.length);
            expect(slice(doc, t).length).toBe(t.end - t.start);
        }
    });

    it('flags every heredoc chunk so formatters can leave it alone', () => {
        const heredoc = toks.filter(t => t.heredoc);
        expect(heredoc).toHaveLength(3);                       // str + tmpl + str
        expect(heredoc.every(t => t.type === T.STR || t.type === T.TMPL)).toBe(true);
        expect(heredoc[0].start).toBe(doc.indexOf('<<EOT'));
    });

    it('keeps heredoc indentation form when using <<-', () => {
        const src = 'b {\n  v = <<-EOT\n    keep\n  EOT\n}';
        const t = tokenizeHcl(src).find(x => x.heredoc);
        expect(t).toBeTruthy();
        expect(src.slice(t.start, t.end).startsWith('<<-EOT')).toBe(true);
    });

    it('classifies literals', () => {
        expect(tokenizeHcl('a = true').map(t => t.type)).toEqual(['key', 'punct', 'bool']);
        expect(tokenizeHcl('a = false').map(t => t.type)).toEqual(['key', 'punct', 'bool']);
        expect(tokenizeHcl('a = null').map(t => t.type)).toEqual(['key', 'punct', 'null']);
        expect(tokenizeHcl('a = 12.5e3').map(t => t.type)).toEqual(['key', 'punct', 'num']);
    });

    it('does not mistake == or => for attribute keys', () => {
        expect(tokenizeHcl('a == 1').map(t => t.type)).toEqual(['id', 'punct', 'num']);

        const arrow = tokenizeHcl('x => y');
        expect(arrow.map(t => t.type)).toEqual(['id', 'punct', 'id']);
        expect(arrow[1].end - arrow[1].start).toBe(2);
    });

    it('treats escaped template openers as literal string text', () => {
        const toks = tokenizeHcl('a = "$${literal}"');
        expect(toks.every(t => t.type !== T.TMPL)).toBe(true);
    });

    it('reports lexical errors without throwing', () => {
        const unterminated = tokenizeHcl('a = "oops');
        expect(unterminated[unterminated.length - 1].type).toBe(T.ERR);

        expect(tokenizeHcl('a = `x`').some(t => t.type === T.ERR)).toBe(true);
    });

    it('marks an unterminated heredoc as an error chunk', () => {
        const toks = tokenizeHcl('a = <<EOT\nnever closed');
        const last = toks[toks.length - 1];
        expect(last.heredoc).toBe(true);
        expect(last.type).toBe(T.ERR);
    });

    it('exposes the oja-style alias', () => {
        expect(tokenizeHCL).toBe(tokenizeHcl);
    });
});

describe('sniffLanguage', () => {
    it('recognises JSON documents', () => {
        expect(sniffLanguage('{"a":1}')).toBe('json');
        expect(sniffLanguage('  [1, 2]')).toBe('json');
        expect(sniffLanguage('// c\n{ "a": 1 }')).toBe('json');
        expect(sniffLanguage('/* c */ { "a": 1 }')).toBe('json');
    });

    it('recognises HCL documents', () => {
        expect(sniffLanguage('resource "a" "b" {\n  x = 1\n}')).toBe('hcl');
        expect(sniffLanguage('use_gitignore = true')).toBe('hcl');
        expect(sniffLanguage('# c\nzip = false')).toBe('hcl');
    });

    it('returns null when there is no strong signal', () => {
        expect(sniffLanguage('   ')).toBeNull();
        expect(sniffLanguage('')).toBeNull();
        expect(sniffLanguage('# only a comment')).toBeNull();
    });
});
