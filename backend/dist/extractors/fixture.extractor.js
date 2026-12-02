import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export class FixtureExtractor {
    fixturePath;
    defaultSlowDelayMs;
    constructor(options) {
        this.fixturePath =
            options?.fixturePath ?? path.resolve(__dirname, '../../fixtures/extraction.json');
        this.defaultSlowDelayMs = options?.defaultSlowDelayMs ?? 5000;
    }
    async extract(_brief, options) {
        const mode = options?.mode ?? 'normal';
        if (mode === 'slow') {
            const delay = options?.delayMs ?? this.defaultSlowDelayMs;
            await new Promise((resolve) => setTimeout(resolve, delay));
        }
        if (mode === 'fail') {
            throw new Error('Simulated extraction failure');
        }
        const raw = await fs.readFile(this.fixturePath, 'utf-8');
        return JSON.parse(raw);
    }
}
