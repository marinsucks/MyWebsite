import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { contactBodySchema } from '../../api/src/routes/contact.schema.ts';

const require = createRequire(new URL('../../api/package.json', import.meta.url));
const Ajv = require('ajv');
const formats = require('ajv-formats');
const standalone = require('ajv/dist/standalone').default;
const { build } = require('esbuild');

const generated = new URL('../../api/node_modules/.cache/mywebsite-pages/', import.meta.url);
const validator = new URL('contact-validator.cjs', generated);
// Compile the same request schema as Fastify ahead of time. Workers disallow runtime code generation.
const ajv = new Ajv({ code: { source: true }, coerceTypes: 'array', useDefaults: true, removeAdditional: true });
formats(ajv);
await mkdir(generated, { recursive: true });
await writeFile(validator, standalone(ajv, ajv.compile(contactBodySchema)));

await build({
	entryPoints: [fileURLToPath(new URL('worker.mjs', import.meta.url))],
	outfile: fileURLToPath(new URL('../../frontend/dist/_worker.js', import.meta.url)),
	alias: { 'contact-body-validator': fileURLToPath(validator) },
	define: { __PAGES_COMMIT_SHA__: JSON.stringify(process.argv[2]) },
	bundle: true,
	format: 'esm',
	platform: 'browser',
	target: 'es2024',
});
