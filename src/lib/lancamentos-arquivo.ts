import * as XLSX from "xlsx";

/**
 * Lê a primeira aba de um Excel ou CSV como matriz de células.
 * Em CSV o texto fica como veio: datas dd/mm/aaaa e códigos como "4.10" não podem ser reinterpretados.
 */
export function readSheetRows(buf: ArrayBuffer, fileName: string): unknown[][] {
  const csv = /\.(csv|txt)$/i.test(fileName);
  const wb = csv
    ? XLSX.read(new TextDecoder("utf-8").decode(buf).replace(/^\uFEFF/, ""), { type: "string", raw: true })
    : XLSX.read(buf, { type: "array", cellDates: true, raw: false, codepage: 65001 });
  const first = wb.SheetNames[0];
  const ws = first ? wb.Sheets[first] : undefined;
  if (!ws) return [];
  return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: "" });
}
