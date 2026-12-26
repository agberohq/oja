/**
 * js/hcl.js
 *
 * HCL2 lexer, parser, formatter, and syntax highlighter.
 * Pure JS — no dependencies, no eval. CSP-safe.
 *
 * Implements HCL Native Syntax Specification:
 * - Structural language: attributes, blocks, bodies
 * - Expression language: literals, operations, conditionals
 * - Template language: interpolations, directives, heredocs
 * - Comments: #, //, /* *\/ with proper lexical scoping
 */


const TT = {
    IDENTIFIER: 'IDENTIFIER',
    STRING: 'STRING',
    NUMBER: 'NUMBER',
    BOOLEAN: 'BOOLEAN',
    NULL: 'NULL',
    EQUALS: 'EQUALS',
    COLON: 'COLON',
    LBRACE: 'LBRACE',
    RBRACE: 'RBRACE',
    LBRACKET: 'LBRACKET',
    RBRACKET: 'RBRACKET',
    LPAREN: 'LPAREN',
    RPAREN: 'RPAREN',
    COMMA: 'COMMA',
    DOT: 'DOT',
    PLUS: 'PLUS',
    MINUS: 'MINUS',
    STAR: 'STAR',
    SLASH: 'SLASH',
    PERCENT: 'PERCENT',
    EQ: 'EQ',
    NEQ: 'NEQ',
    LT: 'LT',
    GT: 'GT',
    LTE: 'LTE',
    GTE: 'GTE',
    AND: 'AND',
    OR: 'OR',
    NOT: 'NOT',
    QUESTION: 'QUESTION',
    ELLIPSIS: 'ELLIPSIS',
    ARROW: 'ARROW',
    COMMENT: 'COMMENT',
    BLOCK_COMMENT: 'BLOCK_COMMENT',
    NEWLINE: 'NEWLINE',
    EOF: 'EOF',
    TEMPLATE_INTERPOLATION: 'TEMPLATE_INTERPOLATION',
    TEMPLATE_DIRECTIVE: 'TEMPLATE_DIRECTIVE',
};

class _Token {
    constructor(type, value, line, col, raw) {
        this.type = type;
        this.value = value;
        this.line = line;
        this.column = col;
        this.raw = raw ?? String(value ?? '');
    }
}


class _Lexer {
    constructor(src) {
        this.src = src;
        this.pos = 0;
        this.line = 1;
        this.col = 1;
    }

    next() {
        this._skipWS();
        if (this.pos >= this.src.length) {
            return new _Token(TT.EOF, null, this.line, this.col, '');
        }

        const ch = this.src[this.pos];
        const sl = this.line, sc = this.col;

        // Comments: # or // (line comments)
        if (ch === '#' || (ch === '/' && this._peek() === '/')) {
            return this._comment(sl, sc);
        }
        // Block comments: /* */
        if (ch === '/' && this._peek() === '*') {
            return this._blockComment(sl, sc);
        }

        // Heredoc: <<DELIM or <<-DELIM
        if (ch === '<' && this._peek() === '<') {
            return this._heredoc(sl, sc);
        }

        // Template interpolation or directive
        if (ch === '$' && this._peek() === '{') {
            return this._templateInterpolation(sl, sc);
        }
        if (ch === '%' && this._peek() === '{') {
            return this._templateDirective(sl, sc);
        }

        // Quoted string
        if (ch === '"') {
            return this._stringLiteral(sl, sc);
        }

        // Number literal
        if (this._isDigit(ch) || (ch === '-' && this._isDigit(this._peek()))) {
            return this._number(sl, sc);
        }

        // Identifier or keyword
        if (this._isLetter(ch) || ch === '_') {
            return this._ident(sl, sc);
        }

        // Two-character operators
        const two = ch + (this._peek() || '');
        const twoOps = new Map([
            ['==', TT.EQ],['!=', TT.NEQ], ['<=', TT.LTE], ['>=', TT.GTE],['&&', TT.AND], ['||', TT.OR], ['=>', TT.ARROW]
        ]);
        if (twoOps.has(two)) {
            this.pos += 2;
            this.col += 2;
            return new _Token(twoOps.get(two), two, sl, sc, two);
        }

        // Ellipsis ...
        if (ch === '.' && this._peek() === '.' && this._peek(2) === '.') {
            this.pos += 3;
            this.col += 3;
            return new _Token(TT.ELLIPSIS, '...', sl, sc, '...');
        }

        // Single-character tokens
        this.pos++;
        this.col++;
        const singles = new Map([
            ['=', TT.EQUALS], [':', TT.COLON],['{', TT.LBRACE], ['}', TT.RBRACE],
            ['[', TT.LBRACKET], [']', TT.RBRACKET], ['(', TT.LPAREN],[')', TT.RPAREN],
            [',', TT.COMMA], ['.', TT.DOT],['+', TT.PLUS], ['-', TT.MINUS],
            ['*', TT.STAR], ['/', TT.SLASH], ['%', TT.PERCENT], ['<', TT.LT],
            ['>', TT.GT],['!', TT.NOT], ['?', TT.QUESTION]
        ]);
        if (singles.has(ch)) {
            return new _Token(singles.get(ch), ch, sl, sc, ch);
        }

        // Newline
        if (ch === '\n') {
            this.line++;
            this.col = 1;
            return new _Token(TT.NEWLINE, '\n', sl, sc, '\n');
        }

        throw new Error(`Unexpected '${ch}' at line ${sl}:${sc}`);
    }

    _peek(n = 1) {
        return this.src[this.pos + n] ?? null;
    }

    _skipWS() {
        while (this.pos < this.src.length) {
            const c = this.src[this.pos];
            if (c === ' ' || c === '\t' || c === '\r') {
                this.pos++;
                this.col++;
            } else {
                break;
            }
        }
    }

    _comment(l, c) {
        const start = this.pos;
        if (this.src[this.pos] === '/' && this._peek() === '/') {
            this.pos += 2;
            this.col += 2;
        } else {
            this.pos++;
            this.col++;
        }
        while (this.pos < this.src.length && this.src[this.pos] !== '\n') {
            this.pos++;
            this.col++;
        }
        const raw = this.src.slice(start, this.pos);
        return new _Token(TT.COMMENT, raw, l, c, raw);
    }

    _blockComment(l, c) {
        const start = this.pos;
        this.pos += 2;
        this.col += 2;
        while (this.pos < this.src.length - 1) {
            if (this.src[this.pos] === '*' && this.src[this.pos + 1] === '/') {
                this.pos += 2;
                this.col += 2;
                break;
            }
            if (this.src[this.pos] === '\n') {
                this.line++;
                this.col = 1;
            } else {
                this.col++;
            }
            this.pos++;
        }
        const raw = this.src.slice(start, this.pos);
        return new _Token(TT.BLOCK_COMMENT, raw, l, c, raw);
    }

    _heredoc(l, c) {
        const start = this.pos;
        this.pos += 2;
        this.col += 2;

        let indentStrip = false;
        if (this.src[this.pos] === '-') {
            indentStrip = true;
            this.pos++;
            this.col++;
        }

        const delimStart = this.pos;
        while (this.pos < this.src.length && this.src[this.pos] !== '\n') {
            this.pos++;
            this.col++;
        }
        const delimiter = this.src.slice(delimStart, this.pos).trim();

        if (this.pos < this.src.length && this.src[this.pos] === '\n') {
            this.pos++;
            this.line++;
            this.col = 1;
        }

        const lines =[];
        while (this.pos < this.src.length) {
            const lineStart = this.pos;
            while (this.pos < this.src.length && this.src[this.pos] !== '\n') {
                this.pos++;
            }
            const lineContent = this.src.slice(lineStart, this.pos);
            const isMatch = indentStrip ? lineContent.trim() === delimiter : lineContent.trimEnd() === delimiter;

            if (isMatch) {
                if (this.pos < this.src.length && this.src[this.pos] === '\n') {
                    this.pos++;
                    this.line++;
                    this.col = 1;
                }
                break;
            }
            lines.push(lineContent);
            if (this.pos < this.src.length && this.src[this.pos] === '\n') {
                this.pos++;
                this.line++;
                this.col = 1;
            }
        }

        let content = lines.join('\n');
        if (indentStrip && lines.length > 0) {
            const nonEmpty = lines.filter(ln => ln.trim());
            if (nonEmpty.length > 0) {
                const minIndent = Math.min(...nonEmpty.map(ln => {
                    const match = ln.match(/^(\s*)/);
                    return match ? match[1].length : 0;
                }));
                content = lines.map(ln => ln.slice(minIndent)).join('\n');
            }
        }

        const raw = this.src.slice(start, this.pos);
        return new _Token(TT.STRING, content, l, c, raw);
    }

    _templateInterpolation(l, c) {
        const start = this.pos;
        this.pos += 2; // consume ${
        this.col += 2;

        let depth = 1;
        let content = '';
        let inStr = false;
        let esc = false;

        while (this.pos < this.src.length && depth > 0) {
            const ch = this.src[this.pos];
            if (inStr) {
                if (esc) esc = false;
                else if (ch === '\\') esc = true;
                else if (ch === '"') inStr = false;

                content += ch;
                this.pos++;
                this.col++;
            } else {
                if (ch === '"') inStr = true;
                else if (ch === '{') depth++;
                else if (ch === '}') depth--;

                if (depth > 0 || ch !== '}') {
                    content += ch;
                }
                this.pos++;
                this.col++;
            }
        }

        if (depth !== 0) {
            throw new Error(`Unterminated template interpolation at line ${l}:${c}`);
        }

        const raw = this.src.slice(start, this.pos);
        return new _Token(TT.TEMPLATE_INTERPOLATION, content, l, c, raw);
    }

    _templateDirective(l, c) {
        const start = this.pos;
        this.pos += 2; // consume %{
        this.col += 2;

        let depth = 1;
        let content = '';
        let inStr = false;
        let esc = false;

        while (this.pos < this.src.length && depth > 0) {
            const ch = this.src[this.pos];
            if (inStr) {
                if (esc) esc = false;
                else if (ch === '\\') esc = true;
                else if (ch === '"') inStr = false;

                content += ch;
                this.pos++;
                this.col++;
            } else {
                if (ch === '"') inStr = true;
                else if (ch === '{') depth++;
                else if (ch === '}') depth--;

                if (depth > 0 || ch !== '}') {
                    content += ch;
                }
                this.pos++;
                this.col++;
            }
        }

        if (depth !== 0) {
            throw new Error(`Unterminated template directive at line ${l}:${c}`);
        }

        const raw = this.src.slice(start, this.pos);
        return new _Token(TT.TEMPLATE_DIRECTIVE, content, l, c, raw);
    }

    _stringLiteral(l, c) {
        const start = this.pos;
        this.pos++; // consume opening "
        this.col++;

        let result = '';
        let escaped = false;
        let templateDepth = 0;
        let inTmplString = false;
        let tmplStringEscaped = false;

        while (this.pos < this.src.length) {
            const ch = this.src[this.pos];

            if (templateDepth === 0) {
                if (!escaped && ch === '$' && this._peek() === '{') {
                    templateDepth++;
                    result += '${';
                    this.pos += 2;
                    this.col += 2;
                    continue;
                }
                if (!escaped && ch === '%' && this._peek() === '{') {
                    templateDepth++;
                    result += '%{';
                    this.pos += 2;
                    this.col += 2;
                    continue;
                }
                if (!escaped && ch === '\\') {
                    escaped = true;
                    this.pos++;
                    this.col++;
                    continue;
                }
                if (!escaped && ch === '"') {
                    this.pos++;
                    this.col++;
                    const raw = this.src.slice(start, this.pos);
                    return new _Token(TT.STRING, result, l, c, raw);
                }
                if (escaped) {
                    if (ch === 'u' || ch === 'U') {
                        const isUpper = ch === 'U';
                        const hexLen = isUpper ? 8 : 4;
                        let hex = '';
                        this.pos++;
                        this.col++;
                        for (let i = 0; i < hexLen && this.pos < this.src.length; i++) {
                            const hc = this.src[this.pos];
                            if (this._isHexDigit(hc)) {
                                hex += hc;
                                this.pos++;
                                this.col++;
                            } else {
                                break;
                            }
                        }
                        if (hex.length === hexLen) {
                            result += String.fromCodePoint(parseInt(hex, 16));
                        } else {
                            result += '\\' + (isUpper ? 'U' : 'u') + hex;
                        }
                    } else {
                        const esc = { 'n': '\n', 't': '\t', 'r': '\r', '"': '"', '\\': '\\' };
                        result += esc[ch] ?? ch;
                        this.pos++;
                        this.col++;
                    }
                    escaped = false;
                } else {
                    result += ch;
                    this.pos++;
                    this.col++;
                }
            } else {
                // Inside template interpolation
                if (inTmplString) {
                    if (tmplStringEscaped) {
                        tmplStringEscaped = false;
                    } else if (ch === '\\') {
                        tmplStringEscaped = true;
                    } else if (ch === '"') {
                        inTmplString = false;
                    }
                    result += ch;
                    this.pos++;
                    this.col++;
                } else {
                    if (ch === '"') {
                        inTmplString = true;
                    } else if (ch === '{') {
                        templateDepth++;
                    } else if (ch === '}') {
                        templateDepth--;
                    }
                    result += ch;
                    this.pos++;
                    this.col++;
                }
            }
        }
        throw new Error(`Unterminated string at line ${l}:${c}`);
    }

    _isHexDigit(ch) {
        return (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F');
    }

    _number(l, c) {
        const start = this.pos;

        // Handle base prefixes: 0x, 0o, 0b
        if (this.src[this.pos] === '0') {
            const next = this.src[this.pos + 1];
            if (next === 'x' || next === 'X') return this._parseBase(l, c, 16, 2);
            if (next === 'o' || next === 'O') return this._parseBase(l, c, 8, 2);
            if (next === 'b' || next === 'B') return this._parseBase(l, c, 2, 2);
        }

        // Optional leading minus
        if (this.src[this.pos] === '-') {
            this.pos++;
            this.col++;
        }

        // Integer part
        while (this.pos < this.src.length && this._isDigit(this.src[this.pos])) {
            this.pos++;
            this.col++;
        }

        // Fractional part
        if (this.src[this.pos] === '.' && this._isDigit(this._peek())) {
            this.pos++;
            this.col++;
            while (this.pos < this.src.length && this._isDigit(this.src[this.pos])) {
                this.pos++;
                this.col++;
            }
        }

        // Exponent
        if (this.pos < this.src.length && 'eE'.includes(this.src[this.pos])) {
            this.pos++;
            this.col++;
            if ('+-'.includes(this.src[this.pos])) {
                this.pos++;
                this.col++;
            }
            while (this.pos < this.src.length && this._isDigit(this.src[this.pos])) {
                this.pos++;
                this.col++;
            }
        }

        const raw = this.src.slice(start, this.pos);
        return new _Token(TT.NUMBER, parseFloat(raw), l, c, raw);
    }

    _parseBase(l, c, base, prefixLen) {
        const start = this.pos;
        this.pos += prefixLen;
        this.col += prefixLen;

        while (this.pos < this.src.length) {
            const ch = this.src[this.pos];
            let valid = false;
            if (base === 16) valid = this._isHexDigit(ch);
            else if (base === 8) valid = ch >= '0' && ch <= '7';
            else if (base === 2) valid = ch === '0' || ch === '1';
            if (valid) {
                this.pos++;
                this.col++;
            } else {
                break;
            }
        }

        const raw = this.src.slice(start, this.pos);
        const digits = raw.slice(prefixLen);
        const value = parseInt(digits || '0', base);
        return new _Token(TT.NUMBER, value, l, c, raw);
    }

    _ident(l, c) {
        const start = this.pos;
        while (this.pos < this.src.length) {
            const ch = this.src[this.pos];
            if (this._isLetter(ch) || this._isDigit(ch) || ch === '_' || ch === '-') {
                this.pos++;
                this.col++;
            } else {
                break;
            }
        }
        const raw = this.src.slice(start, this.pos);

        if (raw === 'true' || raw === 'false') {
            return new _Token(TT.BOOLEAN, raw === 'true', l, c, raw);
        }
        if (raw === 'null') {
            return new _Token(TT.NULL, null, l, c, raw);
        }
        return new _Token(TT.IDENTIFIER, raw, l, c, raw);
    }

    _isDigit(ch) { return ch >= '0' && ch <= '9'; }
    _isLetter(ch) { return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z'); }
}


const _tokenCache = new Map();

function _tokenise(src) {
    if (_tokenCache.has(src)) return _tokenCache.get(src);

    const lexer = new _Lexer(src);
    const tokens =[];
    let t;
    while ((t = lexer.next()).type !== TT.EOF) {
        tokens.push(t);
    }

    if (src.length < 100000) {
        _tokenCache.set(src, tokens);
    }
    return tokens;
}


class _Parser {
    constructor(tokens) {
        this.tokens = tokens;
        this.pos = 0;
        this.data = {};
    }

    peek() { return this.tokens[this.pos] || new _Token(TT.EOF, null, 0, 0, ''); }

    advance() {
        const t = this.tokens[this.pos];
        if (this.pos < this.tokens.length) this.pos++;
        return t || new _Token(TT.EOF, null, 0, 0, '');
    }

    match(type) {
        if (this.peek().type === type) return this.advance();
        return null;
    }

    expect(type, msg) {
        const t = this.peek();
        if (t.type !== type) {
            throw new Error(`${msg} at line ${t.line}:${t.column}, found ${t.type}`);
        }
        return this.advance();
    }

    parse() {
        while (this.peek().type !== TT.EOF) {
            this._skipNewlinesAndComments();
            if (this.peek().type === TT.EOF) break;
            this._parseTopLevel();
        }
        return this.data;
    }

    _skipNewlinesAndComments() {
        while (true) {
            const t = this.peek();
            if (t.type === TT.NEWLINE || t.type === TT.COMMENT || t.type === TT.BLOCK_COMMENT) {
                this.advance();
            } else {
                break;
            }
        }
    }

    _parseTopLevel() {
        this._skipNewlinesAndComments();
        const t = this.peek();
        if (t.type === TT.EOF) return;

        if (t.type === TT.IDENTIFIER) {
            const ident = this.advance();
            this._skipNewlinesAndComments();

            if (this.peek().type === TT.EQUALS) {
                this.advance();
                this.data[ident.value] = this._parseValue();
                return;
            }

            // Block with labels
            const labels =[];
            while (this.peek().type === TT.IDENTIFIER || this.peek().type === TT.STRING) {
                labels.push(this.advance().value);
                this._skipNewlinesAndComments();
            }

            if (this.peek().type === TT.LBRACE) {
                this.advance();
                const blockData = this._parseBlockBody();
                this.expect(TT.RBRACE, 'Expected closing brace for block');

                if (!this.data[ident.value]) this.data[ident.value] =[];
                if (labels.length > 0) blockData.labels = labels;
                this.data[ident.value].push(blockData);
            } else {
                throw new Error(`Expected '=' or '{' after ${ident.value} at line ${ident.line}:${ident.column}`);
            }
        } else {
            this.advance();
        }
    }

    _parseBlockBody() {
        const result = {};
        while (true) {
            this._skipNewlinesAndComments();
            const t = this.peek();
            if (t.type === TT.RBRACE || t.type === TT.EOF) break;

            if (t.type === TT.IDENTIFIER) {
                const ident = this.advance();
                this._skipNewlinesAndComments();

                if (this.peek().type === TT.EQUALS) {
                    this.advance();
                    result[ident.value] = this._parseValue();
                    continue;
                }

                const labels =[];
                while (this.peek().type === TT.IDENTIFIER || this.peek().type === TT.STRING) {
                    labels.push(this.advance().value);
                    this._skipNewlinesAndComments();
                }

                if (this.peek().type === TT.LBRACE) {
                    this.advance();
                    const blockData = this._parseBlockBody();
                    this.expect(TT.RBRACE, 'Expected closing brace for nested block');

                    if (!result[ident.value]) result[ident.value] =[];
                    if (labels.length > 0) blockData.labels = labels;
                    result[ident.value].push(blockData);
                } else {
                    throw new Error(`Expected '=' or '{' in block body at line ${ident.line}:${ident.column}`);
                }
            } else {
                this.advance();
            }
        }
        return result;
    }

    _parseValue() {
        this._skipNewlinesAndComments();
        const t = this.peek();

        switch (t.type) {
            case TT.STRING:
                return this.advance().value;
            case TT.NUMBER:
                return this.advance().value;
            case TT.BOOLEAN:
                return this.advance().value;
            case TT.NULL:
                this.advance();
                return null;
            case TT.LBRACKET:
                return this._parseList();
            case TT.LBRACE:
                return this._parseObject();
            case TT.TEMPLATE_INTERPOLATION:
                this.advance();
                return { _expr: true, template: t.value };
            default:
                return this._skipExpressionValue();
        }
    }

    _parseList() {
        this.advance();
        const items =[];
        while (true) {
            this._skipNewlinesAndComments();
            const t = this.peek();
            if (t.type === TT.RBRACKET || t.type === TT.EOF) break;
            items.push(this._parseValue());
            this._skipNewlinesAndComments();
            if (this.peek().type === TT.COMMA) {
                this.advance();
            } else if (this.peek().type !== TT.RBRACKET && this.peek().type !== TT.EOF) {
                break;
            }
        }
        this.expect(TT.RBRACKET, 'Expected closing bracket');
        return items;
    }

    _parseObject() {
        this.advance();
        const obj = {};
        while (true) {
            this._skipNewlinesAndComments();
            const t = this.peek();
            if (t.type === TT.RBRACE || t.type === TT.EOF) break;

            let key;
            if (t.type === TT.IDENTIFIER || t.type === TT.STRING) {
                key = this.advance().value;
            } else {
                this.advance();
                continue;
            }

            this._skipNewlinesAndComments();
            if (this.peek().type === TT.EQUALS) {
                this.advance();
                obj[key] = this._parseValue();
            } else {
                this.advance();
            }
            this._skipNewlinesAndComments();
            if (this.peek().type === TT.COMMA) this.advance();
        }
        this.expect(TT.RBRACE, 'Expected closing brace');
        return obj;
    }

    _skipExpressionValue() {
        let depth = 0;
        while (true) {
            const t = this.peek();
            if (t.type === TT.EOF) break;
            if ((t.type === TT.NEWLINE || t.type === TT.COMMA) && depth === 0) break;
            if ((t.type === TT.RBRACE || t.type === TT.RBRACKET) && depth === 0) break;
            if ([TT.LPAREN, TT.LBRACE, TT.LBRACKET, TT.TEMPLATE_INTERPOLATION, TT.TEMPLATE_DIRECTIVE].includes(t.type)) depth++;
            if ([TT.RPAREN, TT.RBRACE, TT.RBRACKET].includes(t.type)) depth--;
            this.advance();
        }
        return { _expr: true };
    }
}


export function formatHCL(src) {
    if (!src || src.trim() === '') return '';

    const tokens = _tokenise(src);
    let out = '';
    let indent = 0;
    let needIndent = true;
    let lastWasNewline = false;
    let lastTokenType = null;
    let inBlock = false;
    let pendingNewline = false;
    const ind = () => '  '.repeat(indent);

    // Validate brace balance with line numbers
    const stack = [];
    const pairs = { [TT.LBRACE]: TT.RBRACE,[TT.LBRACKET]: TT.RBRACKET, [TT.LPAREN]: TT.RPAREN };
    for (const t of tokens) {
        if (pairs[t.type]) {
            stack.push({ type: t.type, line: t.line, col: t.column });
        } else if (Object.values(pairs).includes(t.type)) {
            const last = stack.pop();
            if (!last || pairs[last.type] !== t.type) {
                throw new Error(`Mismatched braces at line ${t.line}:${t.column}`);
            }
        }
    }
    if (stack.length > 0) {
        const unclosed = stack[0];
        throw new Error(`Unclosed ${unclosed.type} at line ${unclosed.line}:${unclosed.col}`);
    }

    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        const next = tokens[i + 1];
        const prev = tokens[i - 1];

        // Newline handling
        if (t.type === TT.NEWLINE) {
            if (!lastWasNewline && out.length > 0) {
                out += '\n';
                pendingNewline = false;
            }
            needIndent = true;
            lastWasNewline = true;
            lastTokenType = t.type;
            inBlock = false;
            continue;
        }

        // Comment handling
        if (t.type === TT.COMMENT || t.type === TT.BLOCK_COMMENT) {
            if (needIndent) {
                out += ind();
                needIndent = false;
            }
            if (lastTokenType && ![TT.NEWLINE, TT.COMMENT, TT.BLOCK_COMMENT].includes(lastTokenType)) {
                out = out.trimEnd() + '\n' + ind();
            }
            out += t.raw;
            lastWasNewline = false;
            lastTokenType = t.type;
            continue;
        }

        // Closing brace: dedent first, then output on new line
        if (t.type === TT.RBRACE) {
            indent = Math.max(0, indent - 1);
            out = out.trimEnd();
            out += '\n' + ind() + '}';
            needIndent = false;
            lastWasNewline = true;
            lastTokenType = t.type;
            inBlock = false;
            continue;
        }

        // Apply indentation at line start
        if (needIndent) {
            out += ind();
            needIndent = false;
            lastWasNewline = false;
        }

        // Handle opening brace and ensure each attribute is on its own line
        if (t.type === TT.LBRACE) {
            // Remove trailing space before {
            out = out.trimEnd();

            if (next?.type === TT.RBRACE) {
                out += ' {}';
                i++;
            } else {
                out += ' {';
                indent++;
                // Add newline after opening brace for better formatting
                out += '\n';
                needIndent = true;
                lastWasNewline = true;
                inBlock = true;
            }
            lastTokenType = t.type;
            continue;
        }

        // Ensure attributes within blocks are on separate lines
        if (inBlock && lastTokenType === TT.NEWLINE && t.type === TT.IDENTIFIER && next?.type === TT.EQUALS) {
            // Already have newline, good
        } else if (inBlock && lastTokenType !== TT.NEWLINE && lastTokenType !== TT.LBRACE &&
            (t.type === TT.IDENTIFIER || t.type === TT.STRING) && next?.type === TT.EQUALS) {
            // Need to add newline before attribute
            if (!out.endsWith('\n')) {
                out += '\n' + ind();
                needIndent = false;
            }
        }

        // Token-specific formatting
        switch (t.type) {
            case TT.EQUALS:
            case TT.COLON:
            case TT.ARROW:
                out += ` ${t.raw} `;
                break;

            case TT.COMMA:
                out += ', ';
                break;

            case TT.LBRACKET:
                out += '[';
                break;

            case TT.RBRACKET:
                out += ']';
                break;

            case TT.STRING: {
                let res = '"';
                let idx = 0;
                while (idx < t.value.length) {
                    if ((t.value[idx] === '$' || t.value[idx] === '%') && t.value[idx+1] === '{') {
                        res += t.value[idx] + '{';
                        idx += 2;
                        let tmplDepth = 1;
                        let inStr = false;
                        let esc = false;
                        while (idx < t.value.length && tmplDepth > 0) {
                            let ch = t.value[idx];
                            if (inStr) {
                                if (esc) esc = false;
                                else if (ch === '\\') esc = true;
                                else if (ch === '"') inStr = false;
                            } else {
                                if (ch === '"') inStr = true;
                                else if (ch === '{') tmplDepth++;
                                else if (ch === '}') tmplDepth--;
                            }
                            res += ch;
                            idx++;
                        }
                    } else {
                        let ch = t.value[idx];
                        if (ch === '\n') res += '\\n';
                        else if (ch === '\r') res += '\\r';
                        else if (ch === '\t') res += '\\t';
                        else if (ch === '\\') res += '\\\\';
                        else if (ch === '"') res += '\\"';
                        else res += ch;
                        idx++;
                    }
                }
                res += '"';
                out += res;
                // Space after string only for block labels or specific tokens
                if (next &&[TT.IDENTIFIER, TT.STRING].includes(next.type)) {
                    out += ' ';
                } else if (next && ![TT.COMMA, TT.RBRACKET, TT.RBRACE, TT.NEWLINE, TT.EOF, TT.EQUALS].includes(next.type)) {
                    out += ' ';
                }
                break;
            }

            case TT.IDENTIFIER:
                out += t.raw;
                // Space after identifier for block labels or before non-punctuation
                if (next && [TT.IDENTIFIER, TT.STRING].includes(next.type)) {
                    out += ' ';
                } else if (next && ![TT.COMMA, TT.RBRACKET, TT.RBRACE, TT.NEWLINE, TT.EOF, TT.EQUALS, TT.LBRACE, TT.DOT].includes(next.type)) {
                    out += ' ';
                }
                break;

            case TT.DOT:
                out += '.';
                break;

            // Binary operators: single space padding (no double spaces)
            case TT.PLUS:
            case TT.MINUS:
            case TT.STAR:
            case TT.SLASH:
            case TT.PERCENT:
            case TT.EQ:
            case TT.NEQ:
            case TT.LT:
            case TT.GT:
            case TT.LTE:
            case TT.GTE:
            case TT.AND:
            case TT.OR:
                // Ensure single space before operator if needed
                if (prev && !lastWasNewline && out.length > 0 && out[out.length - 1] !== ' ') {
                    out += ' ';
                }
                out += t.raw;
                // Ensure single space after operator if needed
                if (next && ![TT.COMMA, TT.RBRACKET, TT.RBRACE, TT.RPAREN, TT.NEWLINE, TT.EOF].includes(next.type)) {
                    out += ' ';
                }
                break;

            case TT.NOT:
                out += t.raw;
                if (next && ![TT.RPAREN, TT.RBRACKET, TT.RBRACE, TT.COMMA, TT.NEWLINE, TT.EOF].includes(next.type)) {
                    out += ' ';
                }
                break;

            case TT.TEMPLATE_INTERPOLATION:
            case TT.TEMPLATE_DIRECTIVE:
                out += t.raw;
                break;

            default:
                out += t.raw;
                if (next && ![TT.COMMA, TT.RBRACKET, TT.RBRACE, TT.RPAREN, TT.NEWLINE, TT.EOF, TT.DOT].includes(next.type)) {
                    out += ' ';
                }
        }

        lastTokenType = t.type;
        if (lastWasNewline && ![TT.NEWLINE, TT.COMMENT, TT.BLOCK_COMMENT].includes(t.type)) {
            lastWasNewline = false;
        }
    }

    // Clean up multiple newlines
    return out.replace(/\n\s*\n\s*\n/g, '\n\n').trim();
}

function _isOperator(type) {
    return new Set([
        TT.PLUS, TT.MINUS, TT.STAR, TT.SLASH, TT.PERCENT,
        TT.EQ, TT.NEQ, TT.LT, TT.GT, TT.LTE, TT.GTE,
        TT.AND, TT.OR, TT.NOT
    ]).has(type);
}


const _escHtml = s => String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const _clsMap = new Map([[TT.IDENTIFIER, 'hcl-id'], [TT.STRING, 'hcl-str'],[TT.NUMBER, 'hcl-num'],
    [TT.BOOLEAN, 'hcl-kw'],[TT.NULL, 'hcl-kw'],
    [TT.COMMENT, 'hcl-cmt'],[TT.BLOCK_COMMENT, 'hcl-cmt'],[TT.EQUALS, 'hcl-op'], [TT.COLON, 'hcl-op'],[TT.ARROW, 'hcl-op'],
    [TT.EQ, 'hcl-op'],[TT.NEQ, 'hcl-op'], [TT.LT, 'hcl-op'], [TT.GT, 'hcl-op'],
    [TT.LTE, 'hcl-op'],[TT.GTE, 'hcl-op'], [TT.AND, 'hcl-op'], [TT.OR, 'hcl-op'],
    [TT.NOT, 'hcl-op'], [TT.PLUS, 'hcl-op'],[TT.MINUS, 'hcl-op'],
    [TT.STAR, 'hcl-op'], [TT.SLASH, 'hcl-op'], [TT.PERCENT, 'hcl-op'],
    [TT.LBRACE, 'hcl-punc'],[TT.RBRACE, 'hcl-punc'],
    [TT.LBRACKET, 'hcl-punc'],[TT.RBRACKET, 'hcl-punc'],[TT.LPAREN, 'hcl-punc'], [TT.RPAREN, 'hcl-punc'],[TT.COMMA, 'hcl-punc'], [TT.DOT, 'hcl-punc'],[TT.TEMPLATE_INTERPOLATION, 'hcl-tmpl'],[TT.TEMPLATE_DIRECTIVE, 'hcl-tmpl']
]);

export function highlightHCL(src, options = {}) {
    const { lineNumbers = false, startLine = 1, wrapperClass = 'hcl-code' } = options;
    if (!src || src.trim() === '') return '';

    let html = '', currentLine = startLine, lineHtml = '';
    const tokens = _tokenise(src);

    if (lineNumbers) {
        html += `<div class="${wrapperClass}"><div class="hcl-line-numbers">`;
    } else {
        html += `<div class="${wrapperClass}">`;
    }

    for (const t of tokens) {
        if (t.type === TT.NEWLINE) {
            if (lineNumbers) {
                html += `<div class="hcl-line"><span class="hcl-line-number">${currentLine}</span><span class="hcl-line-content">${lineHtml}</span></div>`;
                lineHtml = '';
                currentLine++;
            } else {
                html += '\n';
            }
            continue;
        }

        const cls = _clsMap.get(t.type);
        let raw;

        if (t.type === TT.STRING) {
            let res = '';
            let idx = 0;
            while (idx < t.value.length) {
                if ((t.value[idx] === '$' || t.value[idx] === '%') && t.value[idx+1] === '{') {
                    res += '</span><span class="hcl-tmpl">' + t.value[idx] + '{';
                    idx += 2;
                    let tmplDepth = 1;
                    let inStr = false;
                    let esc = false;
                    while (idx < t.value.length && tmplDepth > 0) {
                        let ch = t.value[idx];
                        if (inStr) {
                            if (esc) esc = false;
                            else if (ch === '\\') esc = true;
                            else if (ch === '"') inStr = false;
                        } else {
                            if (ch === '"') inStr = true;
                            else if (ch === '{') tmplDepth++;
                            else if (ch === '}') tmplDepth--;
                        }
                        res += _escHtml(ch);
                        idx++;
                    }
                    res += '</span><span class="hcl-str">';
                } else {
                    let ch = t.value[idx];
                    if (ch === '\n') res += '\\n';
                    else if (ch === '\r') res += '\\r';
                    else if (ch === '\t') res += '\\t';
                    else if (ch === '\\') res += '\\\\';
                    else if (ch === '"') res += '\\"';
                    else res += _escHtml(ch);
                    idx++;
                }
            }
            raw = '"' + res + '"';
        } else if (t.type === TT.TEMPLATE_INTERPOLATION || t.type === TT.TEMPLATE_DIRECTIVE) {
            raw = _escHtml(t.raw);
        } else {
            raw = _escHtml(t.raw);
        }

        const span = cls ? `<span class="${cls}">${raw}</span>` : raw;

        if (lineNumbers) {
            lineHtml += span;
        } else {
            html += span;
        }
    }

    if (lineNumbers) {
        if (lineHtml) {
            html += `<div class="hcl-line"><span class="hcl-line-number">${currentLine}</span><span class="hcl-line-content">${lineHtml}</span></div>`;
        }
        html += '</div></div>';
    } else {
        if (lineHtml) html += lineHtml;
        html += '</div>';
    }
    return html;
}


export function parseHCL(src) {
    try {
        const tokens = _tokenise(src);

        // Brace validation
        const stack = [];
        const pairs = { [TT.LBRACE]: TT.RBRACE, [TT.LBRACKET]: TT.RBRACKET, [TT.LPAREN]: TT.RPAREN };
        for (const t of tokens) {
            if (pairs[t.type]) {
                stack.push({ type: t.type, line: t.line, col: t.column });
            } else if (Object.values(pairs).includes(t.type)) {
                const last = stack.pop();
                if (!last || pairs[last.type] !== t.type) {
                    throw new Error(`Unexpected ${t.raw} at line ${t.line}:${t.column}`);
                }
            }
        }
        if (stack.length > 0) {
            const unclosed = stack[0];
            throw new Error(`Unclosed ${unclosed.type} at line ${unclosed.line}:${unclosed.col}`);
        }

        const parser = new _Parser(tokens);
        return { success: true, data: parser.parse() };
    } catch (e) {
        return { success: false, error: e.message };
    }
}

export function validateHCL(src) {
    const result = parseHCL(src);
    return result.success ? null : result.error;
}


let _cssInjected = false;

export const HCL_CSS = `
.hcl-code {
    font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
    font-size: 14px; line-height: 1.5;
    background: #1e1e1e; color: #d4d4d4;
    border-radius: 6px; overflow-x: auto;
}
.hcl-line { display: flex; min-height: 1.5em; }
.hcl-line-number {
    user-select: none; text-align: right;
    padding: 0 12px 0 8px; color: #858585;
    background: #252525; border-right: 1px solid #404040;
    min-width: 3em;
}
.hcl-line-content { flex: 1; padding-left: 8px; white-space: pre; }
.hcl-id   { color: #9cdcfe; }
.hcl-str  { color: #ce9178; }
.hcl-num  { color: #b5cea8; }
.hcl-kw   { color: #569cd6; font-weight: 500; }
.hcl-cmt  { color: #6a9955; font-style: italic; }
.hcl-op   { color: #d4d4d4; font-weight: 500; }
.hcl-punc { color: #d4d4d4; }
.hcl-tmpl { color: #9cdcfe; background: rgba(255,255,255,0.05); border-radius: 3px; padding: 0 2px; }
@media (prefers-color-scheme: light) {
    .hcl-code { background: #f5f5f5; color: #333; }
    .hcl-line-number { background: #e8e8e8; color: #666; border-right-color: #ccc; }
    .hcl-id { color: #0070c0; } .hcl-str { color: #a31515; }
    .hcl-num { color: #098658; } .hcl-kw { color: #0000ff; }
    .hcl-cmt { color: #008000; } .hcl-op, .hcl-punc { color: #000; }
    .hcl-tmpl { background: rgba(0,0,0,0.05); }
}
`;


export function injectHCSS() {
    if (typeof document === 'undefined') return;

    try {
        const exists = Array.from(document.styleSheets || []).some(sheet => {
            try {
                return Array.from(sheet.cssRules || []).some(rule =>
                    rule.cssText?.includes('.hcl-id')
                );
            } catch { return false; }
        });
        if (exists) return;
    } catch {
        if (_cssInjected) return;
    }

    const style = document.createElement('style');
    style.textContent = HCL_CSS;
    document.head.appendChild(style);
    _cssInjected = true;
}

if (typeof window !== 'undefined' && window.document) {
    injectHCSS();
}

/* ════════════════════════════════════════════════════════════════════════════
   Editor integration — source-exact tokenizer, HCL ↔ JSON conversion,
   conservative re-formatting and validation-error localisation.

   Migrated from the Oja Studio HCL bundle (_dev/oja-hcl-integration). It lives
   in this file on purpose: external/hcl.js must stay a single, dependency-free
   module that can be copied, vendored or import-mapped on its own.

   The tokenizer here coexists with the parser's private lexer by design: the
   lexer carries line/column diagnostics for validation, while this one emits
   exact source offsets and splits strings/heredocs at interpolations for
   editors.

   Additive only — every export above this banner is unchanged.
   ═══════════════════════════════════════════════════════════════════════════ */

function isDigit(c) {
    return c >= '0' && c <= '9';
}

export const T = {
    PUNCT : 'punct',
    KEY   : 'key',
    STR   : 'str',
    NUM   : 'num',
    BOOL  : 'bool',
    NUL   : 'null',
    ERR   : 'err',
    /* HCL-only kinds */
    CMT   : 'cmt',   // # … | // … | /* … */
    ID    : 'id',    // identifiers / bare words (var, resource, create…)
    TMPL  : 'tmpl',  // ${ … } / %{ … } template interpolations & directives
};

function hclIsIdentStart(c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
}

function hclIsIdentChar(c) {
    return hclIsIdentStart(c) || (c >= '0' && c <= '9') || c === '-';
}

/** Split a raw string/heredoc range into STR + TMPL sub-tokens. */
function hclStringTokens(tokens, text, start, end, unterminated, heredoc = false) {
    const kind = unterminated ? T.ERR : T.STR;
    let seg = start;
    let i = start;
    while (i < end) {
        // escaped template openers first: $${ and %%{ render literally
        if ((text[i] === '$' || text[i] === '%') &&
            text[i + 1] === text[i] && text[i + 2] === '{') {
            i += 3;
            continue;
        }
        // interpolation opening — ${ or %{
        if ((text[i] === '$' || text[i] === '%') && text[i + 1] === '{') {
            if (i > seg) tokens.push(mk(kind, seg, i));
            // find the matching close brace (braces nest, strings nest inside)
            let depth = 1, j = i + 2, inStr = false, esc = false;
            while (j < end && depth > 0) {
                const ch = text[j];
                if (inStr) {
                    if (esc) esc = false;
                    else if (ch === '\\') esc = true;
                    else if (ch === '"') inStr = false;
                } else if (ch === '"') inStr = true;
                else if (ch === '{') depth++;
                else if (ch === '}') depth--;
                j++;
            }
            tokens.push(mk(T.TMPL, i, Math.min(j, end)));
            i = seg = Math.min(j, end);
            continue;
        }
        i++;
    }
    if (end > seg) tokens.push(mk(kind, seg, end));

    function mk(type, s, e) {
        const tok = { type, start: s, end: e };
        if (heredoc) tok.heredoc = true;   // formatter + converter rely on this
        return tok;
    }
}

/**
 * Tokenize an HCL document.
 * @param {string} text
 * @returns {Array<{type:string, start:number, end:number}>}
 */
export function tokenizeHcl(text) {
    const tokens = [];
    const n = text.length;
    let i = 0;
    let lastMeaningful = '';      // last non-space char seen
    const braceStack = [];        // 'obj' for object constructors — ':' keys only there

    while (i < n) {
        const c = text[i];

        if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }

        /* ── comments ─────────────────────────────────────────────────── */
        if (c === '#' || (c === '/' && text[i + 1] === '/')) {
            let j = text.indexOf('\n', i);
            if (j === -1) j = n;
            tokens.push({ type: T.CMT, start: i, end: j });
            i = j;
            continue;
        }
        if (c === '/' && text[i + 1] === '*') {
            let j = text.indexOf('*/', i + 2);
            j = j === -1 ? n : j + 2;
            tokens.push({ type: T.CMT, start: i, end: j });
            i = j;
            continue;
        }

        /* ── quoted string (single line — strings never span lines) ───── */
        if (c === '"') {
            const start = i;
            i++;
            let closed = false;
            while (i < n) {
                const ch = text[i];
                if (ch === '\\') { i += 2; continue; }
                if (ch === '"') { i++; closed = true; break; }
                if (ch === '\n') { break; }
                i++;
            }
            const end = closed ? i : Math.min(i, n);
            hclStringTokens(tokens, text, start, end, !closed);
            if (closed) lastMeaningful = '"';
            else i = end;
            continue;
        }

        /* ── heredoc: <<DELIM / <<-DELIM … DELIM ──────────────────────── */
        if (c === '<' && text[i + 1] === '<' &&
            (hclIsIdentStart(text[i + 2]) || (text[i + 2] === '-' && hclIsIdentStart(text[i + 3])))) {
            const start = i;
            i += text[i + 2] === '-' ? 3 : 2;
            let d = i;
            while (d < n && (/[A-Za-z0-9_]/.test(text[d]))) d++;
            const delim = text.slice(i, d);
            // find the closing line: trimmed content equals the delimiter
            let close = -1;
            let lineStart = text.indexOf('\n', d);
            while (lineStart !== -1 && lineStart < n) {
                const nextNewline = text.indexOf('\n', lineStart + 1);
                const lineEnd = nextNewline === -1 ? n : nextNewline;
                if (text.slice(lineStart + 1, lineEnd).trim() === delim) { close = lineStart + 1; break; }
                lineStart = nextNewline;
            }
            if (close !== -1) {
                const closingEnd = Math.min(n, text.indexOf('\n', close) === -1 ? n : text.indexOf('\n', close) + 1);
                hclStringTokens(tokens, text, start, closingEnd, false, true);
                i = closingEnd;
            } else {
                hclStringTokens(tokens, text, start, n, true, true);
                i = n;
            }
            lastMeaningful = 'heredoc';
            continue;
        }

        /* ── number ───────────────────────────────────────────────────── */
        if (isDigit(c)) {
            const start = i;
            while (i < n && isDigit(text[i])) i++;
            if (text[i] === '.' && isDigit(text[i + 1])) {
                i++;
                while (i < n && isDigit(text[i])) i++;
            }
            if (text[i] === 'e' || text[i] === 'E') {
                const save = i;
                i++;
                if (text[i] === '+' || text[i] === '-') i++;
                if (isDigit(text[i])) { while (i < n && isDigit(text[i])) i++; }
                else i = save;               // not an exponent after all
            }
            tokens.push({ type: T.NUM, start, end: i });
            lastMeaningful = text.slice(start, i);
            continue;
        }

        /* ── identifier / keyword / attribute key ─────────────────────── */
        if (hclIsIdentStart(c)) {
            const start = i;
            while (i < n && hclIsIdentChar(text[i])) i++;
            const raw = text.slice(start, i);

            // attribute key lookahead: '=' on the same line (but not '==' or '=>')
            let kind = T.ID;
            let p = i;
            while (p < n && (text[p] === ' ' || text[p] === '\t')) p++;
            const nxt = text[p];
            if (nxt === '=' && text[p + 1] !== '=' && text[p + 1] !== '>') kind = T.KEY;
            else if (nxt === ':' && text[p + 1] !== ':'
                     && braceStack[braceStack.length - 1] === 'obj'
                     && (lastMeaningful === '{' || lastMeaningful === ',')) {
                kind = T.KEY;                // object-constructor colon keys
            }
            if (raw === 'true' || raw === 'false') kind = T.BOOL;
            else if (raw === 'null') kind = T.NUL;

            tokens.push({ type: kind, start, end: i });
            lastMeaningful = raw;
            continue;
        }

        /* ── punctuation & operators ──────────────────────────────────── */
        if (c === '{') {
            tokens.push({ type: T.PUNCT, start: i, end: i + 1 });
            braceStack.push('obj');
            lastMeaningful = '{';
            i++;
            continue;
        }
        if (c === '}') {
            tokens.push({ type: T.PUNCT, start: i, end: i + 1 });
            braceStack.pop();
            lastMeaningful = '}';
            i++;
            continue;
        }
        const three = text.slice(i, i + 3);
        const two = text.slice(i, i + 2);
        if (three === '...') {
            tokens.push({ type: T.PUNCT, start: i, end: i + 3 });
            lastMeaningful = '...'; i += 3; continue;
        }
        if (['==', '!=', '>=', '<=', '&&', '||', '=>'].includes(two)) {
            tokens.push({ type: T.PUNCT, start: i, end: i + 2 });
            lastMeaningful = two; i += 2; continue;
        }
        if ('{}[](),:=.+-*/%<>!?'.includes(c)) {
            tokens.push({ type: T.PUNCT, start: i, end: i + 1 });
            lastMeaningful = c;
            i++;
            continue;
        }

        tokens.push({ type: T.ERR, start: i, end: i + 1 });
        lastMeaningful = c;
        i++;
    }
    return tokens;
}

/**
 * Guess the document language from its content.
 * @returns {'json'|'hcl'|null}  null = no strong signal, keep current language
 */
export function sniffLanguage(text) {
    if (!text || !text.trim()) return null;
    let src = text.trimStart();
    // skip leading comments (both JSONC and HCL styles)
    let i = 0;
    for (;;) {
        if (src[i] === '#' || (src[i] === '/' && src[i + 1] === '/')) {
            const j = src.indexOf('\n', i);
            src = j === -1 ? '' : src.slice(j + 1);
        } else if (src[i] === '/' && src[i + 1] === '*') {
            const j = src.indexOf('*/', i + 2);
            src = j === -1 ? '' : src.slice(j + 2);
        } else break;
        src = src.trimStart();
        if (!src) return null;
    }
    const c = src[0];
    if (hclIsIdentStart(c)) return 'hcl';
    if ('{["'.includes(c) || c === '-' || isDigit(c)) return 'json';
    if (c === 't' || c === 'f' || c === 'n') return 'json';
    return null;
}

/** Alias matching the `*HCL` naming used elsewhere in this package. */
export const tokenizeHCL = tokenizeHcl;

/* ── helpers ──────────────────────────────────────────────────────────────── */

const HCL_IDENT_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;

const ESC_MAP = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t' };

/** Escape a string for a double-quoted HCL literal (incl. template escapes). */
export function escapeHclString(s) {
    let out = '';
    for (const ch of String(s)) {
        if (ESC_MAP[ch]) { out += ESC_MAP[ch]; continue; }
        const code = ch.codePointAt(0);
        if (code < 0x20) { out += `\\u${code.toString(16).padStart(4, '0')}`; continue; }
        out += ch;
    }
    // escape template openers so ${ and %{ stay literal.
    // '$$' in a replacement string means one literal '$'; '%' is not special.
    return out.replace(/\$\{/g, '$$${').replace(/%\{/g, '%%{');
}

const IDENT_KEY = (k) => HCL_IDENT_RE.test(k) && !/^-/.test(k);

function decodeStringBody(body) {
    // body = raw inner text of a quoted string (without the surrounding quotes)
    let out = '';
    let i = 0;
    while (i < body.length) {
        const ch = body[i];
        if (ch === '\\' && i + 1 < body.length) {
            const e = body[i + 1];
            const MAP = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\', "'": "'", '`': '`' };
            if (MAP[e]) { out += MAP[e]; i += 2; continue; }
            if (e === 'u') {
                const hex = body.slice(i + 2, i + 6);
                if (/^[0-9a-fA-F]{4}$/.test(hex)) { out += String.fromCharCode(parseInt(hex, 16)); i += 6; continue; }
            }
            out += e; i += 2; continue;
        }
        out += ch;
        i++;
    }
    // HCL template escapes: $${ renders as ${, %%{ renders as %{ — but only
    // when not already part of an interpolation
    return out.replace(/\$\$\{/g, '${').replace(/%%\{/g, '%{');
}

/** Unwrap a label token ("aws_instance" → aws_instance, bare ident stays). */
function labelOfToken(text, tok) {
    const raw = text.slice(tok.start, tok.end);
    if (raw.startsWith('"')) return decodeStringBody(raw.slice(1, -1));
    return raw;
}

/* ── HCL → value ──────────────────────────────────────────────────────────── */

class HclCursor {
    constructor(text, tokens) {
        this.text = text;
        this.tokens = tokens;
        this.i = 0;
        this.lastEnd = 0;            // end offset of the last consumed token
        this.positions = new Map();  // path → {start, end}
    }

    peek(o = 0) { return this.tokens[this.i + o] || null; }

    next() {
        const t = this.tokens[this.i];
        if (t) { this.i++; this.lastEnd = t.end; }
        return t || null;
    }

    skipTrivia() {
        while (this.i < this.tokens.length && this.tokens[this.i].type === T.CMT) this.i++;
    }

    is(ch) {
        const t = this.peek();
        return !!t && t.type === T.PUNCT && this.text[t.start] === ch;
    }
}

/**
 * Convert HCL source to a plain value + position map.
 * @returns {{ok:true, value:any, positions:Map}|{ok:false, error:{offset,message}}}
 */
export function hclToJson(src) {
    const tokens = tokenizeHcl(src);
    const bad = tokens.find(t => t.type === T.ERR);
    if (bad) {
        const near = src.slice(bad.start, Math.min(src.length, bad.start + 24));
        return { ok: false, error: { offset: bad.start, message: `Invalid HCL near ${JSON.stringify(near.slice(0, 20))}` } };
    }

    const cur = new HclCursor(src, tokens);
    const pos = cur.positions;
    pos.set('', { start: 0, end: src.length });

    /* ── values ─────────────────────────────────────────────────────────── */

    function parseValue(path) {
        cur.skipTrivia();
        const t = cur.peek();
        if (!t) return null;

        if (t.type === T.STR) {
            const raw0 = src.slice(t.start, t.end);
            cur.next();
            if (raw0.startsWith('<<')) {
                // heredocs are split into STR/TMPL chunks at interpolations —
                // swallow every chunk of this heredoc before decoding
                while (cur.peek() && cur.peek().heredoc) cur.next();
                return decodeHeredoc(src.slice(t.start, cur.lastEnd));
            }
            return decodeStringBody(raw0.slice(1, -1));
        }
        if (t.type === T.TMPL) {
            // template expression at value position: keep the raw text
            const startTok = t;
            cur.next();
            while (cur.peek() && cur.peek().type === T.TMPL) cur.next();
            return src.slice(startTok.start, cur.lastEnd).replace(/\s+/g, ' ');
        }
        if (t.type === T.NUM) { cur.next(); return Number(src.slice(t.start, t.end)); }
        if (t.type === T.BOOL) { cur.next(); return src.slice(t.start, t.end) === 'true'; }
        if (t.type === T.NUL) { cur.next(); return null; }
        if (cur.is('[')) { cur.next(); return parseList(path); }
        if (cur.is('{')) { cur.next(); return parseObject(path); }
        return parseExpression();
    }

    function parseList(path) {
        const arr = [];
        const open = cur.lastEnd - 1;
        while (cur.i < tokens.length) {
            cur.skipTrivia();
            if (cur.is(']')) { cur.next(); break; }
            const before = cur.i;
            arr.push(parseValue(`${path}[${arr.length}]`));
            if (cur.i === before) cur.next();      // always advance
            cur.skipTrivia();
            if (cur.is(',')) { cur.next(); continue; }
            if (cur.is(']')) { cur.next(); break; }
            if (!cur.peek()) break;
        }
        pos.set(path, { start: open, end: cur.lastEnd });
        return arr;
    }

    function parseObject(path) {
        const obj = {};
        const open = cur.lastEnd - 1;
        while (cur.i < tokens.length) {
            cur.skipTrivia();
            if (cur.is('}')) { cur.next(); break; }

            const t = cur.peek();
            let key = null;
            let keyTok = null;
            if (t && (t.type === T.KEY || t.type === T.ID || t.type === T.BOOL || t.type === T.NUL)) {
                keyTok = t;
                key = src.slice(t.start, t.end);
                cur.next();
            } else if (t && t.type === T.STR && !src.slice(t.start, t.end).startsWith('<<')) {
                keyTok = t;
                key = decodeStringBody(src.slice(t.start, t.end).slice(1, -1));
                cur.next();
            } else { cur.next(); continue; }

            cur.skipTrivia();
            if (cur.is('=') || cur.is(':')) cur.next();

            const childPath = path ? `${path}.${key}` : key;
            if (keyTok) pos.set(childPath + '|k', { start: keyTok.start, end: keyTok.end });
            const valueTok = cur.peek();
            obj[key] = parseValue(childPath);
            pos.set(childPath, { start: valueTok ? valueTok.start : keyTok.end, end: cur.lastEnd });

            cur.skipTrivia();
            if (cur.is(',')) cur.next();
        }
        pos.set(path, { start: open, end: cur.lastEnd });
        return obj;
    }

    function parseExpression() {
        // consume until a depth-0 boundary: ',' ']' '}' or the start of the
        // next attribute/block — the raw source text becomes the value
        const startTok = cur.peek();
        let depth = 0;
        while (cur.i < tokens.length) {
            const t = cur.peek();
            const ch = src[t.start];
            if (depth === 0) {
                if (t.type === T.PUNCT && (ch === ',' || ch === ']' || ch === '}')) break;
                if (t.type === T.KEY) break;
                if (t.type === T.ID && looksLikeAttrStart(cur.i)) break;
            }
            if (t.type === T.PUNCT && (ch === '[' || ch === '{' || ch === '(')) depth++;
            if (t.type === T.PUNCT && (ch === ']' || ch === '}' || ch === ')')) {
                if (depth === 0) break;
                depth--;
            }
            cur.next();
        }
        return src.slice(startTok.start, cur.lastEnd).replace(/\s+/g, ' ').trim();
    }

    /** Does the ID token at index i start a new attribute/block? */
    function looksLikeAttrStart(i) {
        const t = tokens[i];
        if (!t || t.type !== T.ID) return false;
        let p = t.end;
        while (p < src.length && (src[p] === ' ' || src[p] === '\t')) p++;
        if (src[p] === '=' && src[p + 1] !== '=' && src[p + 1] !== '>') return true;
        // ident followed by up to three labels then '{' → block header
        let j = i + 1;
        let labels = 0;
        while (j < tokens.length) {
            const ty = tokens[j].type;
            if (ty === T.CMT) { j++; continue; }
            if (ty === T.STR || ty === T.ID) { labels++; if (labels > 3) return false; j++; continue; }
            break;
        }
        return j < tokens.length && tokens[j].type === T.PUNCT && src[tokens[j].start] === '{';
    }

    function decodeHeredoc(raw) {
        const m = /^<<-?([A-Za-z0-9_]+)/.exec(raw);
        if (!m) return raw;
        const stripIndent = raw.startsWith('<<-');
        let body = raw.slice(m[0].length).replace(/^\n/, '').replace(/\n$/, '');
        const lines = body.split('\n');
        if (lines.length && lines[lines.length - 1].trim() === m[1]) lines.pop();
        body = lines.join('\n');
        if (stripIndent) {
            // HCL <<- : remove the smallest common indent of all lines
            let min = Infinity;
            for (const l of body.split('\n')) {
                if (l.trim() === '') continue;
                const ind = /^[ \t]*/.exec(l)[0].length;
                if (ind < min) min = ind;
            }
            if (min > 0 && min !== Infinity) {
                body = body.split('\n').map(l => l.slice(Math.min(min, /^[ \t]*/.exec(l)[0].length))).join('\n');
            }
        }
        return body;
    }

    /* ── body: attributes + blocks ──────────────────────────────────────── */

    function parseBody(into, prefix) {
        while (cur.i < tokens.length) {
            cur.skipTrivia();
            const t = cur.peek();
            if (!t || (t.type === T.PUNCT && src[t.start] === '}')) return;

            const headIsName = t.type === T.KEY || t.type === T.ID || t.type === T.BOOL || t.type === T.NUL;
            const headIsQuoted = t.type === T.STR && !src.slice(t.start, t.end).startsWith('<<');

            if (!headIsName && !headIsQuoted) { cur.next(); continue; }
            const headTok = cur.next();
            const name = headIsQuoted
                ? decodeStringBody(src.slice(headTok.start, headTok.end).slice(1, -1))
                : src.slice(headTok.start, headTok.end);
            cur.skipTrivia();

            // attribute? (keys may be bare identifiers or quoted strings)
            if (cur.is('=') || cur.is(':')) {
                cur.next();
                cur.skipTrivia();
                const valueTok = cur.peek();
                const childPath = prefix ? `${prefix}.${name}` : name;
                pos.set(childPath + '|k', { start: headTok.start, end: headTok.end });
                into[name] = parseValue(childPath);
                pos.set(childPath, { start: valueTok ? valueTok.start : headTok.end, end: cur.lastEnd });
                continue;
            }

            // a quoted head without '=' is not an attribute — skip it
            if (headIsQuoted) continue;

            // block: labels then '{'
            const labels = [];
            while (true) {
                cur.skipTrivia();
                const l = cur.peek();
                if (l && (l.type === T.STR || l.type === T.ID)) { labels.push(labelOfToken(src, l)); cur.next(); continue; }
                break;
            }
            if (!cur.is('{')) continue;       // malformed — the head was consumed, keep going
            cur.next();                        // '{'

            const typePath = prefix ? `${prefix}.${name}` : name;
            const blockPath = labels.length ? `${typePath}.${labels.join('.')}` : typePath;
            if (!pos.has(typePath)) pos.set(typePath, { start: headTok.start, end: src.length });
            for (let k = 1; k <= labels.length; k++) {
                const lp = `${typePath}.${labels.slice(0, k).join('.')}`;
                if (!pos.has(lp)) pos.set(lp, { start: headTok.start, end: src.length });
            }

            const body = {};
            parseBody(body, blockPath);

            cur.skipTrivia();
            if (cur.is('}')) cur.next();
            const end = cur.lastEnd;
            pos.set(typePath, { start: headTok.start, end });
            for (let k = 1; k <= labels.length; k++) {
                const lp = `${typePath}.${labels.slice(0, k).join('.')}`;
                pos.set(lp, { start: headTok.start, end });
            }

            // attach: scaffolding node holds label chains + repeated bodies
            let node = into;
            if (!node[name] || typeof node[name] !== 'object' || Array.isArray(node[name])) node[name] = {};
            node = node[name];
            for (const lab of labels) {
                if (!node[lab] || typeof node[lab] !== 'object' || Array.isArray(node[lab])) node[lab] = {};
                node = node[lab];
            }
            if (!node.__bodies) node.__bodies = [];
            node.__bodies.push(body);
        }
    }

    const root = {};
    parseBody(root, '');

    /* ── collapse the __bodies scaffolding into plain JSON ──────────────── */

    function assemble(v) {
        if (Array.isArray(v)) return v.map(assemble);
        if (!v || typeof v !== 'object') return v;

        const bodies = Array.isArray(v.__bodies) ? v.__bodies.map(assemble) : null;
        const attrs = {};
        for (const k of Object.keys(v)) {
            if (k === '__bodies') continue;
            attrs[k] = assemble(v[k]);
        }
        if (!bodies || bodies.length === 0) {
            return Object.keys(attrs).length ? attrs : {};
        }
        if (bodies.length === 1) {
            return Object.keys(attrs).length ? { ...bodies[0], ...attrs } : bodies[0];
        }
        return bodies;
    }

    const value = assemble(root);
    return { ok: true, value, positions: pos };
}

/* ── value → HCL ──────────────────────────────────────────────────────────── */

function serializeScalar(v) {
    if (v === null) return 'null';
    if (typeof v === 'string') return `"${escapeHclString(v)}"`;
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
    if (typeof v === 'boolean') return String(v);
    return 'null';
}

/** Inline object constructor { k = v, … } — used inside lists. */
function serializeInlineObject(obj, indent, depth) {
    const keys = Object.keys(obj);
    if (keys.length === 0) return '{}';
    const pad = indent.repeat(depth + 1);
    const parts = keys.map(k =>
        `${pad}${IDENT_KEY(k) ? k : `"${escapeHclString(k)}"`} = ${serializeAttrValue(obj[k], indent, depth + 1)}`);
    return `{\n${parts.join(',\n')}\n${indent.repeat(depth)}}`;
}

function serializeAttrValue(v, indent, depth) {
    if (v === null || typeof v !== 'object') return serializeScalar(v);
    if (Array.isArray(v)) {
        if (v.length === 0) return '[]';
        const pad = indent.repeat(depth + 1);
        const items = v.map(x => `${pad}${serializeAttrValue(x, indent, depth + 1)}`);
        return `[\n${items.join(',\n')}\n${indent.repeat(depth)}]`;
    }
    return serializeInlineObject(v, indent, depth);
}

const isBlockish = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0;

/** Accept '  ' | '\t' | 2 (spaces) as the indent unit. */
function unitOf(indent) {
    if (typeof indent === 'number') return ' '.repeat(Math.max(1, Math.min(8, indent)));
    return indent || '  ';
}

function emitBody(obj, out, indent, depth) {
    const pad = indent.repeat(depth);
    for (const k of Object.keys(obj)) {
        const v = obj[k];
        const keyTok = IDENT_KEY(k) ? k : `"${escapeHclString(k)}"`;
        if (isBlockish(v)) {
            out.push(`${pad}${keyTok} {`);
            emitBody(v, out, indent, depth + 1);
            out.push(`${pad}}`);
            continue;
        }
        if (Array.isArray(v) && v.some(isBlockish)) {
            // list of objects → one anonymous block per item
            for (const item of v) {
                if (isBlockish(item)) {
                    out.push(`${pad}${keyTok} {`);
                    emitBody(item, out, indent, depth + 1);
                    out.push(`${pad}}`);
                } else {
                    out.push(`${pad}${keyTok} = ${serializeScalar(item)}`);
                }
            }
            continue;
        }
        out.push(`${pad}${keyTok} = ${serializeAttrValue(v, indent, depth)}`);
    }
}

/**
 * Serialize a JSON value as an HCL document.
 * Objects become blocks, lists of objects become repeated anonymous blocks,
 * everything else becomes attributes.
 * @param {any} value
 * @param {string} indent  indent unit (spaces or a tab)
 * @returns {string} HCL text
 */
export function jsonToHcl(value, indent = '  ') {
    const unit = unitOf(indent);
    if (value === null || typeof value !== 'object') return `${serializeScalar(value)}\n`;
    if (Array.isArray(value)) {
        return `items = ${serializeAttrValue(value, unit, 0)}\n`;
    }
    const out = [];
    emitBody(value, out, unit, 0);
    return `${out.join('\n')}\n`;
}

/* ── HCL re-formatting (safe, line-based) ─────────────────────────────────── */

/**
 * Re-indent HCL source. Conservative by design: physical lines are never
 * re-flowed (expressions stay on their original line); only leading
 * indentation is recomputed, using tokenizer tokens so brackets inside
 * strings, comments and heredoc bodies are never counted.
 * @param {string} src
 * @param {string} indentUnit  default two spaces
 * @returns {string|null} formatted text, or null when unsafe (invalid tokens)
 */
export function formatHclText(src, indentUnit = '  ') {
    const unit = unitOf(indentUnit);
    const tokens = tokenizeHcl(src);
    if (tokens.some(t => t.type === T.ERR)) return null;

    const lines = src.split('\n');
    const out = [];
    let depth = 0;
    let ti = 0;
    let lineStart = 0;

    for (const line of lines) {
        const lineEnd = lineStart + line.length;

        // tokens that begin on this physical line
        const lineTokens = [];
        while (ti < tokens.length && tokens[ti].start < lineEnd) {
            lineTokens.push(tokens[ti]);
            ti++;
        }

        const trimmed = line.trim();

        // continuation line (heredoc body or block-comment interior):
        // every token on the line belongs to a heredoc, or a token that
        // started on an earlier line still spans it
        const prevTok = ti - lineTokens.length > 0 ? tokens[ti - lineTokens.length - 1] : null;
        const isContinuation = (lineTokens.length > 0 && lineTokens.every(t => t.heredoc)) ||
            (prevTok && prevTok.end > lineStart);
        if (isContinuation) { out.push(line); lineStart = lineEnd + 1; continue; }

        if (trimmed === '') { out.push(''); lineStart = lineEnd + 1; continue; }

        let d = depth;
        if (/^[)\]}]/.test(trimmed)) d = Math.max(0, d - 1);
        out.push(unit.repeat(d) + trimmed);

        // depth comes from punctuation tokens only — strings, comments and
        // heredocs are opaque, so their brackets never affect indentation
        let net = 0;
        for (const t of lineTokens) {
            if (t.type !== T.PUNCT) continue;
            const c = src[t.start];
            if (c === '{' || c === '[' || c === '(') net++;
            else if (c === '}' || c === ']' || c === ')') net--;
        }
        depth = Math.max(0, depth + net);
        lineStart = lineEnd + 1;
    }

    // drop trailing blank lines the split produced, then a single final newline
    while (out.length && out[out.length - 1] === '') out.pop();
    return `${out.join('\n')}\n`.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

/* ── validation-error localisation ────────────────────────────────────────── */

function lineStarts(text) {
    const starts = [0];
    for (let i = 0; i < text.length; i++) {
        if (text.charCodeAt(i) === 10) starts.push(i + 1);
    }
    return starts;
}

const TOKEN_NAMES = {
    LBRACE: '{', RBRACE: '}', LBRACKET: '[', RBRACKET: ']', LPAREN: '(', RPAREN: ')',
    EQUALS: '=', COMMA: ',', COLON: ':', NEWLINE: 'newline', EOF: 'end of input',
};

/**
 * Turn a `parseHCL()` error message into an exact source position.
 *
 * `parseHCL()` reports `… at line L:C`; editors need an offset. When the
 * message has no usable column (older builds emitted `undefined` on unclosed
 * braces) this falls back to the first invalid token, then to the innermost
 * unclosed bracket.
 *
 * @param {string} text     the document that failed validation
 * @param {string} rawMsg   `parseHCL(...).error`
 * @returns {{message:string, reason:string, offset:number, line:number, col:number}}
 */
export function locateHclError(text, rawMsg) {
    const m = /at line (\d+):(\d+|undefined|NaN)?/i.exec(rawMsg);
    let line = 1, col = 1;
    let fromMessage = false;
    if (m && m[2] !== undefined && !isNaN(parseInt(m[2], 10))) {
        line = parseInt(m[1], 10);
        col = parseInt(m[2], 10);
        fromMessage = true;
    }

    let offset = -1;
    if (fromMessage) {
        const starts = lineStarts(text);
        const l = Math.min(line, starts.length);
        offset = Math.min(text.length, starts[l - 1] + Math.max(0, col - 1));
    } else {
        // fallback 1 — first tokenizer-invalid token
        const toks = tokenizeHcl(text);
        const bad = toks.find(t => t.type === T.ERR);
        if (bad) {
            offset = bad.start;
        } else {
            // fallback 2 — first unclosed bracket
            const stack = [];
            for (const t of toks) {
                if (t.type !== T.PUNCT) continue;
                const c = text[t.start];
                if ('{[('.includes(c)) stack.push({ c, start: t.start });
                else if ('}])'.includes(c) && stack.length) stack.pop();
            }
            if (stack.length) offset = stack[stack.length - 1].start;
        }
        if (offset < 0) offset = 0;
        let l = 1, last = -1;
        for (let i = 0; i < offset && i < text.length; i++) {
            if (text.charCodeAt(i) === 10) { l++; last = i; }
        }
        line = l;
        col = offset - last;
    }

    // Humanise token-type names (`LBRACE` → `{`) and strip the position suffix.
    let reason = String(rawMsg || 'Invalid HCL')
        .replace(/\b(LBRACE|RBRACE|LBRACKET|RBRACKET|LPAREN|RPAREN|EQUALS|COMMA|COLON|NEWLINE|EOF)\b/g,
            (n) => TOKEN_NAMES[n] || n)
        .replace(/\s*,?\s*at line \d+:[\dundefinedNa]+\s*$/i, '')
        .replace(/\s+found [A-Z_]+\s*$/, '')
        .trim();

    return { message: reason || 'Invalid HCL', offset, line, col, reason: reason || 'Invalid HCL' };
}
