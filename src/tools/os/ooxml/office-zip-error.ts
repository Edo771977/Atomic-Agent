// Keep the original diagnostic for Office callers. Only a bounded, single-line
// version of an archive-supplied part name may leave the document worker.
export class OfficeZipError extends Error {
  readonly diagnostic: string;
  readonly packageDiagnostic: string;

  constructor(reason: string, part?: string) {
    const describe = (name: string) => `Office package part ${JSON.stringify(name)} ${reason}`;
    super(part === undefined ? reason : describe(part));
    this.packageDiagnostic = part === undefined ? reason : "Office package part " + reason;
    if (part === undefined) {
      this.diagnostic = reason;
    } else {
      const clean = part.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "");
      this.diagnostic = describe(clean.length > 96 ? clean.slice(0, 95) + "…" : clean);
    }
  }
}
