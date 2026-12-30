import { afterEach, describe, expect, it, vi } from "vitest";
import { logVoiceDiagnostic } from "./voiceDiagnostics";

describe("voice diagnostics", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes structured development events without transcript content", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});

    logVoiceDiagnostic("recognition.result", { resultCount: 2, textLength: 18 });

    expect(debug).toHaveBeenCalledWith("[JARVIS voice]", {
      event: "recognition.result",
      resultCount: 2,
      textLength: 18,
    });
  });
});
