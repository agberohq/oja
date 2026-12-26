/**
 * tests/core/imports.test.js
 *
 * Inline module scripts run from blob: URLs, which cannot resolve relative
 * specifiers. Oja makes them absolute, and must do so for minified pages too.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { rewriteImports } from '../../src/js/core/_imports.js';
import { execScripts } from '../../src/js/core/_exec.js';

const BASE = 'http://h/pages/x.html';
const LIB  = 'http://h/lib/o.js';

describe('rewriteImports — specifiers', () => {
    it.each([
        ['spaced',             `import { a } from '../lib/o.js';`,        `import { a } from '${LIB}';`],
        ['minified',           `import{a}from"../lib/o.js";`,             `import{a}from"${LIB}";`],
        ['minified, no name',  `import"../lib/o.js";`,                    `import"${LIB}";`],
        ['export from',        `export*from"../lib/o.js";`,               `export*from"${LIB}";`],
        ['several on a line',  `import{a}from"../lib/o.js";import{b}from"./b.js";a(b)`, `import{a}from"${LIB}";import{b}from"http://h/pages/b.js";a(b)`],
        ['root-absolute',      `import{a}from"/lib/o.js";`,               `import{a}from"${LIB}";`],
        ['comment between',    `import{a}from/* x */"../lib/o.js";`,      `import{a}from/* x */"${LIB}";`],
        ['attributes',         `import d from"../lib/o.js"with{type:"json"}`, `import d from"${LIB}"with{type:"json"}`],
        ['dynamic',            `const m=await import("../lib/o.js")`,     `const m=await import("${LIB}")`],
        ['dynamic, template',  'import(`../lib/o.js`)',                   `import(\`${LIB}\`)`],
        ['dynamic, computed',  'import(`./${n}.js`);import("./p/"+n)',    'import(`http://h/pages/${n}.js`);import("http://h/pages/p/"+n)'],
    ])('%s', (_, source, want) => {
        expect(rewriteImports(source, BASE)).toBe(want);
    });
});

describe('rewriteImports — keeps its place in one-line code', () => {
    // The import comes last: it is only found if everything in front was read right.
    it.each([
        ['quote in a regex',        `const e=s=>s.replace(/"/g,"&quot;");`],
        ['quotes in a class',       `const r=/['"/]/;`],
        ['slashes in a regex',      String.raw`const u=/^https?:\/\//;`],
        ['regex after if (…)',      `if(a)/"/.test(b);`],
        ['division',                `const a=b/c,d=(e)/f,g=h[0]/i;let n=1;n++/2;`],
        ['nested templates',        'const h=`${a?`${b?"`":\'"\'}`:/`/}`;'],
        ['object in a template',    'const h=`${f({a:{b:"}"}})}`;'],
        ['keyword as a property',   `a.return/b;c.typeof/"x".length;`],
    ])('%s', (_, code) => {
        expect(rewriteImports(`${code}import("./z.js")`, BASE)).toBe(`${code}import("http://h/pages/z.js")`);
    });
});

describe('rewriteImports — leaves everything else alone', () => {
    it.each([
        ['bare and full specifiers', `import a from"lodash";import"https://x/y.js";import"//cdn/z.js"`],
        ['text in a string',         `const t='import{a}from"./x"'`],
        ['text in a template',       'const t=`import{a}from"./x"`'],
        ['text in a comment',        `// import "./x"\n/* from "./x" */`],
        ['methods',                  `Array.from("./x");o.import("./y")`],
        ['object keys',              `({from:"./x",import:"./y"})`],
        ['unfinished source',        'const a=`./x'],
    ])('%s', (_, source) => {
        expect(rewriteImports(source, BASE)).toBe(source);
    });
});

describe('execScripts — minified page', () => {
    afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });

    it('hands the browser a module without relative specifiers', async () => {
        const blobs = [];
        vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob); return 'blob:shim-minified'; });
        const page = document.createElement('div');
        page.innerHTML = '<p>x</p><script type=module>import{on}from"../lib/o.js";on()</script>';
        document.body.appendChild(page);
        execScripts(page, BASE, {});
        expect(blobs).toHaveLength(1);
        expect(await blobs[0].text()).toContain(`import{on}from"${LIB}";on()`);
    });
});

// Some minifiers treat a raw NUL as the end of the file and drop the rest of it
// without an error, so separators have to be written as escapes.
describe('source files', () => {
    it('contain no raw control characters', () => {
        const root = path.resolve(import.meta.dirname, '../..');
        const offenders = ['src', 'external', 'build'].flatMap((dir) =>
            fs.readdirSync(path.join(root, dir), { recursive: true })
                .filter((f) => f.endsWith('.js'))
                .map((f) => path.join(dir, f))
                // eslint-disable-next-line no-control-regex
                .filter((f) => /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(fs.readFileSync(path.join(root, f), 'utf8'))));
        expect(offenders).toEqual([]);
    });
});
