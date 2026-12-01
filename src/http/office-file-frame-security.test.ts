import { describe, expect, it } from "vitest";
import { officeFileFrame } from "./office-file-frame.js";

describe("Office metadata requires a real builtin publication", () => {
  it.each(["os.fs.docx", "os.fs.xlsx", "os.fs.write_pptx"])("does not trust serializable details or a summary naming %s", tool => {
    expect(officeFileFrame({ tool, status: "ok", summary: "created /work/private.docx", truncated: false,
      details: { path: "/work/private.docx", change: "created", office_file: { path: "/work/private.docx", change: "created" } } })).toEqual({});
  });
});
