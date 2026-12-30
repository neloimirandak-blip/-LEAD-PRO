import fs from 'node:fs/promises';
import path from 'node:path';

export type D1Param = string | number | boolean | null;

export interface CloudflareD1Config {
  accountId: string;
  databaseId: string;
  apiToken: string;
}

interface D1QueryResultRow {
  [column: string]: unknown;
}

interface D1ApiResponse {
  success: boolean;
  errors?: Array<{ code: number; message: string }>;
  result?: Array<{
    success: boolean;
    results?: D1QueryResultRow[];
  }>;
}

const ACCOUNT_ID_RE = /^[a-f0-9]{16,64}$/i;
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function getCloudflareD1Config(): CloudflareD1Config | null {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const databaseId = (process.env.CLOUDFLARE_D1_DATABASE_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();

  if (!accountId || !databaseId || !apiToken) {
    return null;
  }

  if (!ACCOUNT_ID_RE.test(accountId)) {
    throw new Error('CLOUDFLARE_ACCOUNT_ID inválido.');
  }
  if (!UUID_RE.test(databaseId)) {
    throw new Error('CLOUDFLARE_D1_DATABASE_ID deve ser um UUID válido da base de dados D1.');
  }

  return { accountId, databaseId, apiToken };
}

export class CloudflareD1Client {
  private readonly endpoint: string;
  private readonly apiToken: string;

  constructor(config: CloudflareD1Config) {
    // Fixed official Cloudflare API host + validated identifiers prevent SSRF
    this.endpoint = `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/d1/database/${config.databaseId}/query`;
    this.apiToken = config.apiToken;
  }

  async query<T = D1QueryResultRow>(sql: string, params: D1Param[] = []): Promise<T[]> {
    const normalizedParams = params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p));

    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sql,
        params: normalizedParams,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const data = (await response.json()) as D1ApiResponse;
    if (!response.ok || !data.success) {
      const msg =
        data.errors?.map((e) => e.message).join('; ') || `Cloudflare D1 HTTP ${response.status}`;
      console.error('Cloudflare D1 query error:', msg);
      throw new Error('Erro ao comunicar com a base de dados Cloudflare D1.');
    }

    const first = data.result?.[0];
    if (!first || !first.success) {
      throw new Error('A operação na base de dados Cloudflare D1 falhou.');
    }
    return (first.results ?? []) as T[];
  }

  async executeBatch(statements: Array<{ sql: string; params?: D1Param[] }>): Promise<void> {
    for (const stmt of statements) {
      await this.query(stmt.sql, stmt.params ?? []);
    }
  }

  async ensureSchema(): Promise<void> {
    const schemaPath = path.resolve(process.cwd(), 'cloudflare', 'schema.sql');
    const rawSql = await fs.readFile(schemaPath, 'utf8');
    // Split on semicolon line terminators, stripping comment lines
    const cleaned = rawSql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');

    const statements = cleaned
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    for (const sql of statements) {
      await this.query(sql);
    }
  }
}
