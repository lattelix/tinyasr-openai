import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {loadEngine, modelId, sampleRate} from './engine.mjs';

const exec = promisify(execFile);
const allowedHost = /^(127\.0\.0\.1|localhost)(:\d+)?$/;
const maxBytes = 64 * 1024 ** 2;
const maxSeconds = 30 * 60;
const acceptedLanguages = new Set(['en', 'ru', 'uk']);
const formats = new Set(['json', 'verbose_json', 'text', 'srt', 'vtt']);
const port = Number(process.env.PORT ?? 8765);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');

class RequestError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

async function formData(request) {
    const type = request.headers['content-type'];
    if (!type?.startsWith('multipart/form-data;')) {
        throw new RequestError(415, 'Expected multipart/form-data');
    }
    if (Number(request.headers['content-length']) > maxBytes) {
        throw new RequestError(413, 'File exceeds the 64 MiB request limit');
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of request.iterator({destroyOnReturn: false})) {
        bytes += chunk.length;
        if (bytes > maxBytes) throw new RequestError(413, 'File exceeds the 64 MiB request limit');
        chunks.push(chunk);
    }
    try {
        return await new Response(Buffer.concat(chunks, bytes), {headers: {'content-type': type}}).formData();
    } catch {
        throw new RequestError(400, 'Invalid multipart body');
    }
}

async function decode(file) {
    const temp = await mkdtemp(join(tmpdir(), 'tinyasr-openai-'));
    try {
        const input = join(temp, 'audio');
        await writeFile(input, Buffer.from(await file.arrayBuffer()), {mode: 0o600});
        let stdout;
        try {
            ({stdout} = await exec(process.env.FFMPEG || 'ffmpeg', [
                '-nostdin', '-v', 'error', '-protocol_whitelist', 'file', '-i', input,
                '-vn', '-ac', '1', '-ar', String(sampleRate), '-t', String(maxSeconds + 1),
                '-f', 'f32le', '-',
            ], {encoding: 'buffer', timeout: 120_000, maxBuffer: (maxSeconds + 2) * sampleRate * 4}));
        } catch (error) {
            if (error.code === 'ENOENT') throw new RequestError(503, 'FFmpeg is missing from PATH');
            throw new RequestError(422, 'Could not decode the audio');
        }
        if (!stdout.length) throw new RequestError(422, 'The file contains no decodable audio');
        if (stdout.length > maxSeconds * sampleRate * 4) {
            throw new RequestError(413, 'Audio exceeds 30 minutes');
        }
        return stdout;
    } finally {
        await rm(temp, {recursive: true, force: true});
    }
}

function timestamp(seconds, delimiter) {
    const total = Math.round(seconds * 1000);
    const digits = (value, width) => String(value).padStart(width, '0');
    return [digits(Math.floor(total / 3600000), 2), digits(Math.floor(total / 60000) % 60, 2),
        digits(Math.floor(total / 1000) % 60, 2)].join(':') + delimiter + digits(total % 1000, 3);
}
function send(response, status, value, type = 'application/json') {
    response.writeHead(status, {'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store'});
    response.end(type === 'application/json' ? JSON.stringify(value) : value);
}
function sendTranscript(response, format, result) {
    if (format === 'json') return send(response, 200, {text: result.text});
    if (format === 'verbose_json') {
        const segments = result.segments.map(({words, ...segment}) => ({
            ...segment,
            // Whisper diagnostics have no tinyasr equivalents. These defaults satisfy strict clients.
            seek: Math.round(segment.start * 100),
            tokens: [],
            temperature: 0,
            avg_logprob: 0,
            compression_ratio: 1,
            no_speech_prob: 0,
        }));
        return send(response, 200, {
            ...result, task: 'transcribe', segments,
            words: result.segments.flatMap(segment => segment.words),
        });
    }
    if (format === 'text') return send(response, 200, result.text, 'text/plain');
    const srt = format === 'srt';
    const separator = srt ? ',' : '.';
    const cues = result.segments.map((segment, i) => {
        const timing = `${timestamp(segment.start, separator)} --> ${timestamp(segment.end, separator)}`;
        return [srt ? i + 1 : '', timing, segment.text].filter(Boolean).join('\n');
    }).join('\n\n');
    return send(response, 200, (srt ? '' : 'WEBVTT\n\n') + cues + '\n', srt ? 'text/plain' : 'text/vtt');
}

const transcribe = await loadEngine();
let busy = false;
const server = createServer(async (request, response) => {
    try {
        if (!allowedHost.test(request.headers.host ?? '') || request.headers.origin) {
            throw new RequestError(403, 'Only local desktop clients are supported');
        }
        if (request.method === 'GET' && request.url === '/v1/models') {
            return send(response, 200, {object: 'list', data: [
                {id: modelId, object: 'model', created: 0, owned_by: 'local'},
            ]});
        }
        if (request.method !== 'POST' || request.url !== '/v1/audio/transcriptions') {
            throw new RequestError(404, 'Unknown endpoint');
        }
        if (busy) throw new RequestError(429, 'A transcription is already in progress');
        busy = true;
        try {
            const form = await formData(request);
            const file = form.get('file');
            const model = form.get('model');
            const language = form.get('language');
            const format = form.get('response_format') || 'json';
            if (!(file instanceof File) || !file.size) throw new RequestError(400, 'An audio file is required');
            if (model && model !== modelId && model !== 'whisper-1') throw new RequestError(400, 'Unknown model');
            if (language && !acceptedLanguages.has(language)) throw new RequestError(400, 'Language must be en, ru, or uk');
            if (!formats.has(format)) throw new RequestError(400, 'Unknown response format');
            const samples = await decode(file);
            sendTranscript(response, format, transcribe(samples, language || 'en,ru,uk'));
        } finally {
            busy = false;
        }
    } catch (error) {
        if (response.destroyed) return;
        const status = error instanceof RequestError ? error.status : 500;
        send(response, status, {error: {type: status === 500 ? 'server_error' : 'invalid_request_error',
            message: status === 500 ? 'Transcription failed' : error.message}});
    }
});
server.requestTimeout = 120_000;
server.listen(port, '127.0.0.1', () => console.log(`tinyasr ready on http://127.0.0.1:${port}/v1`));
