/**
 * oja/_imports.js
 * Rewrite the module specifiers of an inline <script type="module"> so that it
 * can run from a blob: URL.
 *
 * A blob: URL has no hierarchy to resolve './x', '../x' or '/x' against, so every
 * such specifier must become absolute first. Bare specifiers ('lodash') are left
 * for the page's import map, and full URLs are already usable.
 *
 * The source is tokenized just far enough to tell code from strings, templates,
 * regular expressions and comments. Whitespace is never assumed: a minifier turns
 * `import { a } from './x'` into `import{a}from"./x"`, and puts whole files on one
 * line, where a quote inside a regular expression must not be taken for a string.
 */

const ID_START = /[\p{ID_Start}$_#\\]/u;
const ID_PART  = /[\p{ID_Continue}$\u200c\u200d\\]/u;
const LINE_END = /[\n\r\u2028\u2029]/;

// After these a slash starts a regular expression; after any other name it divides.
const BEFORE_REGEX = new Set([
    'return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new',
    'else', 'do', 'instanceof', 'yield', 'await', 'extends', 'default',
]);
// `if (x) /re/.test(y)` — the parentheses belong to the statement, not to a call.
const PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

/**
 * @param {string} source module source text
 * @param {string} base   absolute URL of the document the script came from
 * @returns {string}
 */
export function rewriteImports(source, base) {
    const L = source.length;
    let out    = '';
    let copied = 0;       // source[0..copied) is already in `out`
    let i      = 0;
    let prev   = '';      // last significant token: a name, one punctuator, or a kind
    let before = '';      // the token before `prev`
    const parens = [];    // the token in front of each open '('
    const braces = [];    // true for each open '${', false for each open '{'

    const token = (t) => { before = prev; prev = t; };

    // Only a name directly followed by a string is unambiguous, so this decides
    // from the two tokens in front of the literal.
    const isSpecifier = () => {
        if (prev === 'from')   return before !== '.';
        if (prev === 'import') return before !== '.';
        return prev === '(' && before === 'import' && parens.at(-1)?.dynamicImport === true;
    };

    // Replace source[from..to), the text between the quotes, if it needs a base.
    const rewrite = (from, to) => {
        const spec = source.slice(from, to);
        if (!/^(?:\.{0,2}\/|\.{1,2}$)/.test(spec) || spec.startsWith('//') || spec.includes('\\')) return;
        let url;
        try   { url = new URL(spec, base).href; }
        catch { return; }
        out += source.slice(copied, from) + url.replace(/'/g, '%27');
        copied = to;
    };

    // Scan template characters from `i` up to the closing backtick or a '${'.
    const template = (specifier) => {
        const start = i;
        while (i < L && source[i] !== '`') {
            if (source[i] === '\\') { i += 2; continue; }
            if (source[i] === '$' && source[i + 1] === '{') break;
            i++;
        }
        if (specifier) rewrite(start, Math.min(i, L));
        if (source[i] === '`') { i++; token('value'); return; }
        i += 2;
        braces.push(true);
        token('{');
    };

    while (i < L) {
        const ch = source[i];

        if (/\s/.test(ch)) { i++; continue; }

        if (ch === '/' && source[i + 1] === '/') {
            while (i < L && !LINE_END.test(source[i])) i++;
            continue;
        }
        if (ch === '/' && source[i + 1] === '*') {
            const end = source.indexOf('*/', i + 2);
            i = end === -1 ? L : end + 2;
            continue;
        }

        if (ch === '"' || ch === "'") {
            const specifier = isSpecifier();
            const start = ++i;
            while (i < L && source[i] !== ch && source[i] !== '\n') i += source[i] === '\\' ? 2 : 1;
            if (specifier) rewrite(start, Math.min(i, L));
            i++;
            token('value');
            continue;
        }
        if (ch === '`') {
            const specifier = isSpecifier();
            i++;
            template(specifier);
            continue;
        }

        if (ch === '/' && _regexAllowed(prev)) {
            const end = _regexEnd(source, i);
            if (end > 0) { i = end; token('value'); continue; }
        }

        if (ID_START.test(ch)) {
            const start = i++;
            while (i < L && ID_PART.test(source[i])) i++;
            // `obj.return / 2` is a property, whatever it is called.
            const word = source.slice(start, i);
            token(prev === '.' && word !== 'from' && word !== 'import' ? 'value' : word);
            continue;
        }
        if (/[0-9]/.test(ch)) {
            i++;
            while (i < L && /[0-9a-zA-Z_.]/.test(source[i])) i++;
            token('value');
            continue;
        }

        if (ch === '(') {
            parens.push({ statement: PAREN_KEYWORDS.has(prev), dynamicImport: prev === 'import' && before !== '.' });
        } else if (ch === ')') {
            i++;
            token(parens.pop()?.statement ? 'statement)' : ')');
            continue;
        } else if (ch === '{') {
            braces.push(false);
        } else if (ch === '}' && braces.pop() === true) {
            i++;
            template(false);
            continue;
        } else if ((ch === '+' || ch === '-') && source[i + 1] === ch) {
            i += 2;
            token('++');
            continue;
        }
        i++;
        token(ch);
    }

    return copied === 0 ? source : out + source.slice(copied);
}

// Whether a '/' after these tokens starts a regular expression. A '}' is taken as
// the end of a block, which it nearly always is at that position.
function _regexAllowed(prev) {
    if (prev === '' || BEFORE_REGEX.has(prev)) return true;
    if (prev === ')' || prev === ']' || prev === '++' || prev === 'value') return false;
    return !ID_START.test(prev[0]) || prev === 'statement)';
}

// Index just past a regular expression starting at `i`, or 0 if there is none.
function _regexEnd(source, i) {
    let inClass = false;
    for (let j = i + 1; j < source.length; j++) {
        const c = source[j];
        if (LINE_END.test(c)) return 0;
        if (c === '\\') j++;
        else if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) {
            j++;
            while (j < source.length && /[a-z]/i.test(source[j])) j++;
            return j;
        }
    }
    return 0;
}
