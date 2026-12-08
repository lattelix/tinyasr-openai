import {createHash} from 'node:crypto';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const revision = '58079749c5b6b7a42b5fba3a7d14f9e65af2baa1';
const base = `https://raw.githubusercontent.com/dkaraush/tinyasr/${revision}/`;
const assetDir = new URL('./assets/', import.meta.url);
const assets = {
    'web/tinyasr.wasm': '09807c5c2b8f031bccbafd93175b11929e3dd66be72a6f0c854f7eabda53245e',
    'models/en-ru-uk.tzf.gz': '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
    'models/silero_vad.onnx.gz': 'cf8770c9376f65ffb8c6667bbca0edb993d9768902b3a0200b1041bcb16adaa4',
};
const assetURL = path => new URL(path.split('/').at(-1), assetDir);
const digest = value => createHash('sha256').update(value).digest('hex');

export async function readAssets() {
    return Promise.all(Object.entries(assets).map(async ([path, hash]) => {
        let data;
        try {
            data = await readFile(assetURL(path));
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            throw new Error('Model assets are missing. Run node assets.mjs first.');
        }
        if (digest(data) !== hash) throw new Error(`Invalid asset checksum: ${path}`);
        return data;
    }));
}

async function download() {
    await mkdir(assetDir, {recursive: true});
    for (const [path, hash] of Object.entries(assets)) {
        const response = await fetch(new URL(path, base), {signal: AbortSignal.timeout(90_000)});
        if (!response.ok) throw new Error(`Could not download ${path}: ${response.status}`);
        const data = Buffer.from(await response.arrayBuffer());
        if (digest(data) !== hash) throw new Error(`Invalid asset checksum: ${path}`);
        const tmp = new URL(randomUUID(), assetDir);
        try {
            await writeFile(tmp, data, {flag: 'wx'});
            await rename(tmp, assetURL(path));
        } finally {
            await rm(tmp, {force: true});
        }
        console.log(`Verified ${path}`);
    }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await download();
