"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.encryptWithMasterKey = encryptWithMasterKey;
exports.bootstrapSecretsEnv = bootstrapSecretsEnv;
const crypto_1 = require("crypto");
const fs_1 = require("fs");
const path_1 = require("path");
const ENC_PREFIX = 'enc:v1';
const SENSITIVE_ENV_KEYS = [
    'DATABASE_URL',
    'REDIS_PASSWORD',
    'JWT_SECRET',
    'S3_ACCESS_KEY',
    'S3_SECRET_KEY',
    'DOUBAO_API_KEY',
    'ELEVENLABS_API_KEY',
    'SEEDDANCE_API_KEY',
    'INFSH_API_KEY',
    'INFERENCE_API_KEY',
    'SEED_ADMIN_PASSWORD',
    'SECRETS_MASTER_KEY',
];
const ENV_FILES_TO_SCAN = ['.env', '.env.local'];
function parseBool(value, defaultValue) {
    if (!value)
        return defaultValue;
    const normalized = value.trim().toLowerCase();
    if (normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on')
        return true;
    if (normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off')
        return false;
    return defaultValue;
}
function parseEnvFile(content) {
    const values = new Map();
    const lines = content.split(/\r?\n/);
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#'))
            continue;
        const match = trimmed.match(/^(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/);
        if (!match)
            continue;
        const key = match[1];
        let value = match[2].trim();
        if ((value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
        }
        values.set(key, value);
    }
    return values;
}
function deriveKey(masterKey) {
    return (0, crypto_1.createHash)('sha256').update(masterKey).digest();
}
function decryptWithMasterKey(payload, masterKey) {
    const parts = payload.split(':');
    if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') {
        throw new Error(`Unsupported encrypted secret format: ${payload.slice(0, 16)}...`);
    }
    const iv = Buffer.from(parts[2], 'base64');
    const tag = Buffer.from(parts[3], 'base64');
    const encrypted = Buffer.from(parts[4], 'base64');
    const key = deriveKey(masterKey);
    const decipher = (0, crypto_1.createDecipheriv)('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
function encryptWithMasterKey(plainText, masterKey) {
    const key = deriveKey(masterKey);
    const iv = (0, crypto_1.randomBytes)(12);
    const cipher = (0, crypto_1.createCipheriv)('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${ENC_PREFIX}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}
function bootstrapSecretsEnv(cwd = process.cwd()) {
    const allowPlaintextInEnvFile = parseBool(process.env.ALLOW_PLAINTEXT_ENV_SECRETS, false);
    for (const [key, value] of Object.entries(process.env)) {
        if (!key.endsWith('_FILE'))
            continue;
        if (!value)
            continue;
        const baseKey = key.slice(0, -5);
        if (process.env[baseKey])
            continue;
        const filePath = value.trim();
        if (!filePath)
            continue;
        if (!(0, fs_1.existsSync)(filePath)) {
            throw new Error(`Secret file not found for ${key}: ${filePath}`);
        }
        process.env[baseKey] = (0, fs_1.readFileSync)(filePath, 'utf8').trim();
    }
    const encryptedEntries = Object.entries(process.env).filter(([key, value]) => key.endsWith('_ENC') && !!value);
    if (encryptedEntries.length > 0) {
        const masterKey = process.env.SECRETS_MASTER_KEY;
        if (!masterKey) {
            throw new Error('Missing SECRETS_MASTER_KEY for decrypting *_ENC secrets');
        }
        for (const [encKey, encValue] of encryptedEntries) {
            const baseKey = encKey.slice(0, -4);
            if (process.env[baseKey])
                continue;
            process.env[baseKey] = decryptWithMasterKey(encValue, masterKey);
        }
    }
    if (allowPlaintextInEnvFile)
        return;
    for (const fileName of ENV_FILES_TO_SCAN) {
        const filePath = (0, path_1.join)(cwd, fileName);
        if (!(0, fs_1.existsSync)(filePath))
            continue;
        const content = (0, fs_1.readFileSync)(filePath, 'utf8');
        const parsed = parseEnvFile(content);
        for (const sensitiveKey of SENSITIVE_ENV_KEYS) {
            const raw = parsed.get(sensitiveKey);
            if (!raw)
                continue;
            const value = raw.trim();
            if (!value)
                continue;
            throw new Error(`Sensitive key ${sensitiveKey} cannot be stored in plaintext in ${fileName}. Use ${sensitiveKey}_ENC or ${sensitiveKey}_FILE.`);
        }
    }
}
//# sourceMappingURL=secrets.js.map