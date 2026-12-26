#!/usr/bin/env node
/**
 * scripts/verify-package.js
 *
 * Guards the published surface against manifest drift.
 *
 * Run after `make all` (CI runs `npm run verify:package` between the build and
 * `npm publish`). It checks, using the real filesystem:
 *
 *   1. every literal target in package.json exists on disk
 *   2. `files` ships build/, src/ and external/
 *   3. the bare specifier and the "./full" / "./core" / "./hcl" subpaths
 *      are declared and resolve
 *   4. Node can resolve the package by its own name (self-reference)
 *   5. the HCL module loads, exposes its documented API and round-trips a
 *      trivial document
 *
 * Why this exists: in 98f7872 the bundles were split into core/full and the
 * Makefile outputs were renamed, but package.json kept pointing at
 * build/oja.min.js + build/oja.esm.js. Nothing noticed because the CDN and
 * import-map documentation used explicit full.esm.js paths. See
 * tests/core/packaging.test.js for the source-level contract test.
 */

import fs   from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg  = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const problems = [];
const isBuildTarget = (target) => target.startsWith('./build/');

function collectTargets(node, out = []) {
    if (typeof node === 'string') {
        if (node.startsWith('./') && !node.includes('*')) out.push(node);
    } else if (node && typeof node === 'object') {
        for (const value of Object.values(node)) collectTargets(value, out);
    }
    return out;
}

const targets = [...new Set([
    pkg.main,
    pkg.module,
    ...collectTargets(pkg.exports),
].filter(Boolean))];

if (targets.length === 0) {
    problems.push('package.json declares no entry points (main/module/exports).');
}

for (const target of targets) {
    if (!fs.existsSync(path.join(root, target))) {
        problems.push(
            isBuildTarget(target)
                ? `missing entry point: ${target} — run "make all"`
                : `missing entry point: ${target}`
        );
    }
}

for (const required of ['build/', 'src/', 'external/']) {
    if (!Array.isArray(pkg.files) || !pkg.files.includes(required)) {
        problems.push(`"files" must include "${required}" for the published tarball`);
    }
}

for (const subpath of ['.', './full', './core', './hcl']) {
    if (!pkg.exports?.[subpath]) problems.push(`exports["${subpath}"] is not declared`);
}

// Node must be able to resolve the package by its own name (exports/specifier check).
try {
    const resolved = import.meta.resolve(pkg.name);
    if (!resolved.includes('/build/')) {
        problems.push(`self-reference resolved outside build/: ${resolved}`);
    }
} catch (e) {
    problems.push(`cannot resolve "${pkg.name}" by its own name: ${e.message}`);
}

// The HCL module is a separate, unbundled ES module — resolve it and prove it
// loads with the API the docs promise. It must stay a single file: no imports,
// so it can also be copied or vendored on its own.
const HCL_API = [
    'parseHCL', 'validateHCL', 'formatHCL', 'highlightHCL', 'HCL_CSS', 'injectHCSS',
    'T', 'tokenizeHcl', 'tokenizeHCL', 'sniffLanguage',
    'hclToJson', 'jsonToHcl', 'formatHclText', 'escapeHclString', 'locateHclError',
];

try {
    const specifier = `${pkg.name}/hcl`;
    const resolved = import.meta.resolve(specifier);
    if (!resolved.endsWith('/external/hcl.js')) {
        problems.push(`"${specifier}" resolved to an unexpected file: ${resolved}`);
    }

    const hcl = await import(specifier);
    for (const name of HCL_API) {
        if (!(name in hcl)) problems.push(`HCL module does not export "${name}"`);
    }

    // Behavioural smoke checks: a module that loads but is internally broken
    // still fails here.
    if (hcl.parseHCL('a = 1').success !== true) {
        problems.push('HCL engine failed to parse a trivial document');
    }
    if (!hcl.tokenizeHcl('a = 1').some(t => t.type === 'key')) {
        problems.push('HCL tokenizer did not classify an attribute key');
    }
    if (hcl.hclToJson('a = 1').value?.a !== 1) {
        problems.push('HCL converter failed to convert a trivial document');
    }
    if (!hcl.jsonToHcl({ a: 1 }).includes('a = 1')) {
        problems.push('HCL serializer failed to serialise a trivial object');
    }
    if (hcl.formatHclText('a {\nb = 1\n}') !== 'a {\n  b = 1\n}\n') {
        problems.push('HCL conservative formatter produced unexpected output');
    }
} catch (e) {
    problems.push(`cannot load or exercise "${pkg.name}/hcl": ${e.message}`);
}

// The runtime version export must match the manifest (see scripts/sync-version.js).
try {
    const entry = fs.readFileSync(path.join(root, 'src', 'oja.js'), 'utf8');
    const match = entry.match(/export const VERSION = '([^']+)'/);
    if (!match) {
        problems.push('src/oja.js does not export VERSION');
    } else if (match[1] !== pkg.version) {
        problems.push(
            `src/oja.js VERSION (${match[1]}) does not match package.json (${pkg.version}) — ` +
            `run "node scripts/sync-version.js"`
        );
    }
} catch (e) {
    problems.push(`cannot read src/oja.js: ${e.message}`);
}

if (problems.length > 0) {
    console.error('[verify-package] FAILED');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
}

console.log(`[verify-package] OK — ${targets.length} entry points verified for ${pkg.name}@${pkg.version}`);
