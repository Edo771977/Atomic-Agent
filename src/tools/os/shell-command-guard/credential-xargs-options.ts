/** GNU option boundaries for credential inspection, including optional attached values. */
export function credentialXargsOptions(options: readonly string[]) {
  let placeholder = "", unknownPlaceholder = false, unknown = false, nul = false;
  let maxArgs: number | undefined, opaqueInput = false;
  const marker = (value: string) => { placeholder = value; unknownPlaceholder ||= !value || /[$`\\]/.test(value); };
  for (let i = 0; i < options.length; i++) {
    const option = options[i]!;
    if (option === "--") break;
    if (option.startsWith("--")) {
      const equals = option.indexOf("="), name = equals < 0 ? option : option.slice(0, equals);
      const attached = equals < 0 ? undefined : option.slice(equals + 1);
      if (name === "--null") nul = true;
      else if (name === "--replace") marker(attached ?? "{}");
      else if (["--eof", "--max-lines"].includes(name)) opaqueInput = true;
      else if (["--max-args", "--max-procs", "--delimiter", "--arg-file", "--max-chars", "--process-slot-var"].includes(name)) {
        const value = attached ?? options[++i];
        if (value === undefined) unknown = true;
        if (name === "--max-args") maxArgs = Number(value);
        else if (["--delimiter", "--arg-file", "--max-chars"].includes(name)) opaqueInput = true;
      } else if (!["--no-run-if-empty", "--verbose", "--interactive", "--exit", "--open-tty", "--show-limits", "--help", "--version"].includes(name)) unknown = true;
      continue;
    }
    if (!option.startsWith("-") || option === "-") { unknown = true; continue; }
    for (let j = 1; j < option.length; j++) {
      const flag = option[j]!;
      if (flag === "0") nul = true;
      else if ("rptxo".includes(flag)) continue;
      else if ("eil".includes(flag)) {
        if (flag === "i") marker(option.slice(j + 1) || "{}");
        else opaqueInput = true;
        break;
      } else if ("InLPdEsa".includes(flag)) {
        const value = option.slice(j + 1) || options[++i];
        if (value === undefined) unknown = true;
        if (flag === "I") marker(value ?? "");
        else if (flag === "n") maxArgs = Number(value);
        else if (flag !== "P") opaqueInput = true;
        break;
      } else unknown = true;
    }
  }
  return { placeholder, unknownPlaceholder, unknown, nul, maxArgs, opaqueInput };
}
