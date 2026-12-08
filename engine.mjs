import {gunzipSync} from 'node:zlib';
import {readAssets} from './assets.mjs';

export const sampleRate = 16000;
export const modelId = 'tinyasr-en-ru-uk';

export async function loadEngine() {
    const [wasm, modelGzip, vadGzip] = await readAssets();
    const {instance} = await WebAssembly.instantiate(wasm, {env: {now: () => performance.now() / 1000}});
    const x = instance.exports;
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const mem = () => new Uint8Array(x.memory.buffer);
    function allocate(data) {
        const address = x.tinyasr_alloc(data.byteLength);
        mem().set(data, address);
        return [address, data.byteLength];
    }
    function readString(address) {
        if (!address) return '';
        const bytes = mem();
        const end = bytes.indexOf(0, address);
        if (end < 0) throw new Error('Invalid tinyasr response');
        return decoder.decode(bytes.subarray(address, end));
    }
    const model = allocate(gunzipSync(modelGzip));
    const vad = allocate(gunzipSync(vadGzip));
    const error = x.tinyasr_alloc(256);
    let handle;
    try {
        handle = x.tinyasr_load(...model, ...vad, error, 256);
        if (!handle) throw new Error(readString(error) || 'tinyasr could not load model');
    } finally {
        x.tinyasr_dealloc(...model);
        x.tinyasr_dealloc(...vad);
        x.tinyasr_dealloc(error, 256);
    }

    return function transcribe(pcm, languages) {
        const audio = allocate(pcm);
        const codes = allocate(encoder.encode(languages + '\0'));
        let stream;
        try {
            stream = x.tinyasr_file_new(handle, audio[0], pcm.byteLength / 4, codes[0], 1);
            if (!stream) throw new Error('tinyasr could not open decoded PCM');
            const segments = [];
            for (let result; (result = x.tinyasr_file_next(stream)); ) {
                const words = JSON.parse(readString(result));
                if (!words.length) continue;
                segments.push({
                    id: segments.length,
                    start: words[0].start,
                    end: words.at(-1).end,
                    text: words.map((word, i) => (i && !word.join ? ' ' : '') + word.text).join(''),
                    words: words.map(word => ({word: word.text, start: word.start, end: word.end})),
                });
            }
            return {
                text: segments.map(segment => segment.text).join(' '),
                duration: pcm.byteLength / 4 / sampleRate,
                language: readString(x.tinyasr_file_lang(stream)),
                segments,
            };
        } finally {
            if (stream) x.tinyasr_file_free(stream);
            x.tinyasr_dealloc(...audio);
            x.tinyasr_dealloc(...codes);
        }
    };
}
