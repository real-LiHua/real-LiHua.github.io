// Type declarations for the platform SDK modules. The SDK is injected by the
// Telegram serverless runtime, so it is not an npm package; these declarations
// Let the TypeScript sources type-check locally without changing runtime code.

declare module "sdk/db" {
  export interface Column<TColumn = unknown> {
    readonly name: string;
    notNull: () => Column<TColumn>;
    primaryKey: (options?: { autoIncrement?: boolean }) => Column<TColumn>;
    unique: () => Column<TColumn>;
    default: (value: unknown) => Column<TColumn>;
  }

  export type ColumnValue<TColumn> = TColumn extends Column<infer TValue> ? TValue : never;

  export type Row<PProjection extends Record<string, Column>> = {
    [KKey in keyof PProjection]: ColumnValue<PProjection[KKey]>;
  };

  export type Table<TSchema extends Record<string, Column>> = TSchema & {
    readonly name: string;
  };

  export interface Index {
    readonly name: string;
    readonly columns: readonly Column[];
  }

  export interface Expression {
    readonly kind: "expression";
  }

  export interface IndexBuilder {
    on: (...columns: Column[]) => Index;
  }

  export function table<TSchema extends Record<string, Column>>(
    name: string,
    columns: TSchema,
    indexes?: (columns: TSchema) => Record<string, Index>,
  ): Table<TSchema>;

  export function integer(name?: string): Column<number>;
  export function integer(
    name: string | undefined,
    options: { mode: "timestamp" | "timestamp_ms" },
  ): Column<Date>;
  export function integer(name: string | undefined, options: { mode: "boolean" }): Column<boolean>;
  export function integer(name?: string, options?: { mode?: "json" | "bytes" }): Column;
  export function text(name?: string): Column<string>;
  export function boolean(name?: string): Column<boolean>;
  export function real(name?: string): Column<number>;
  export function numeric(name?: string): Column<number>;
  export function blob(name?: string): Column<Uint8Array>;
  export function json(name?: string): Column;

  export function index(name: string): IndexBuilder;

  export function eq<TValue>(left: Column<TValue>, right: TValue | null | undefined): Expression;
  export function and(...expressions: Expression[]): Expression;
  export function asc<TValue>(column: Column<TValue>): Expression;
  export function desc<TValue>(column: Column<TValue>): Expression;

  export interface SelectBuilder<PProjection extends Record<string, Column>> {
    from: <TSchema extends Record<string, Column>>(
      table: Table<TSchema>,
    ) => SelectBuilder<PProjection>;
    where: (expression: Expression) => SelectBuilder<PProjection>;
    orderBy: (...orders: Expression[]) => SelectBuilder<PProjection>;
    all: () => Promise<Row<PProjection>[]>;
    get: () => Promise<Row<PProjection> | undefined>;
  }

  export interface InsertReturningBuilder<RColumns extends Record<string, Column>> extends Promise<
    Row<RColumns>[]
  > {
    all: () => Promise<Row<RColumns>[]>;
    run: () => Promise<unknown>;
  }

  export interface InsertBuilder<TSchema extends Record<string, Column>> {
    values: (values: Partial<Row<TSchema>>) => InsertBuilder<TSchema>;
    returning: <RColumns extends Record<string, Column>>(
      columns: RColumns,
    ) => InsertReturningBuilder<RColumns>;
    returning: () => InsertReturningBuilder<TSchema>;
    run: () => Promise<unknown>;
  }

  export interface UpdateBuilder<TSchema extends Record<string, Column>> {
    set: (values: Partial<Row<TSchema>>) => UpdateBuilder<TSchema>;
    where: (expression: Expression) => UpdateBuilder<TSchema>;
    run: () => Promise<unknown>;
  }

  export interface DeleteBuilder<TSchema extends Record<string, Column>> {
    where: (expression: Expression) => DeleteBuilder<TSchema>;
    run: () => Promise<unknown>;
  }

  export interface Db {
    select: <PProjection extends Record<string, Column>>(
      projection: PProjection,
    ) => SelectBuilder<PProjection>;
    insert: <TSchema extends Record<string, Column>>(
      table: Table<TSchema>,
    ) => InsertBuilder<TSchema>;
    update: <TSchema extends Record<string, Column>>(
      table: Table<TSchema>,
    ) => UpdateBuilder<TSchema>;
    delete: <TSchema extends Record<string, Column>>(
      table: Table<TSchema>,
    ) => DeleteBuilder<TSchema>;
  }

  export const db: Db;
}

declare module "sdk" {
  export { db } from "sdk/db";

  export interface TelegramUser {
    id: number;
    first_name?: string;
    last_name?: string;
    username?: string;
    language_code?: string;
    is_premium?: boolean;
  }

  export interface TelegramChat {
    id: number;
    type: string;
  }

  export type TelegramInitData = {
    user?: TelegramUser;
    chat?: TelegramChat;
    auth_date?: number;
    start_param?: string;
  } & Record<string, unknown>;

  export type EndpointContext = {
    initData?: TelegramInitData;
  } & Record<string, unknown>;

  export type EndpointInput = Record<string, unknown>;

  export type EndpointParameters = Record<string, unknown>;

  export class EndpointError extends Error {
    public constructor(description: string, parameters?: EndpointParameters);
  }

  export interface BotApiErrorShape extends Error {
    code: number;
    description?: string;
    method?: string;
    parameters?: Record<string, unknown>;
  }

  export class BotApiError extends Error {
    public code: number;
    public description?: string;
    public method?: string;
    public parameters?: Record<string, unknown>;
  }

  export interface ChatInfo {
    id: number;
    type: string;
    title?: string;
    username?: string;
  }

  export interface ChatMember {
    status: string;
    user?: TelegramUser;
  }

  export interface Api {
    getChat: (params: { chat_id: number }) => Promise<ChatInfo | null>;
    getChatAdministrators: (params: { chat_id: number }) => Promise<ChatMember[] | null>;
    getChatMember: (params: { chat_id: number; user_id: number }) => Promise<ChatMember | null>;
    getChatMemberCount: (params: { chat_id: number }) => Promise<number | null>;
    sendMessage: (params: { chat_id: number; text: string }) => Promise<unknown>;
  }

  export const api: Api;

  export interface FetchResponse {
    ok: boolean;
    status: number;
    statusText: string;
    url: string;
    headers: { get: (name: string) => string | null; has: (name: string) => boolean };
    json: () => Promise<unknown>;
    text: () => Promise<string>;
  }

  export interface FetchOptions {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }

  export const fetch: (input: string, init?: FetchOptions) => Promise<FetchResponse>;

  export interface Cache {
    get: <T = unknown>(key: string) => Promise<T | null>;
    set: (key: string, value: unknown, options?: { ttl?: number }) => Promise<boolean>;
  }

  export const cache: Cache;

  export const kv: Cache;

  export interface Tasks {
    enqueue: (
      name: string,
      input?: Record<string, unknown>,
      options?: { delay?: number; at?: number | Date },
    ) => Promise<void>;
  }

  export const tasks: Tasks;
}
