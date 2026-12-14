declare module '*vendor/sql-wasm.cjs' {
  export interface SqlJsStatic {
    Database: new (data?: Uint8Array) => {
      exec(sql: string): Array<{ columns: string[]; values: unknown[][] }>;
      close(): void;
    };
  }

  const initSqlJs: (options?: { locateFile?: (file: string) => string }) => Promise<SqlJsStatic>;
  export default initSqlJs;
}

declare module '*vendor/parquet.js' {
  export { parquetMetadataAsync, parquetReadObjects } from 'hyparquet';
}

declare module '*vendor/psd.js' {
  export { readPsd } from 'ag-psd';
}
