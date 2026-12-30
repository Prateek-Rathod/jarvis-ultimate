import { afterEach, describe, expect, it } from "vitest";
import {
  getAssistantStatus,
  setAssistantStatus,
  subscribeToAssistantStatus,
} from "./assistantStatus";

afterEach(() => {
  setAssistantStatus("ready");
});

describe("shared assistant status", () => {
  it("notifies subscribers when the assistant state changes", () => {
    const observed: string[] = [];
    const unsubscribe = subscribeToAssistantStatus(() => {
      observed.push(getAssistantStatus());
    });

    setAssistantStatus("listening");
    setAssistantStatus("speaking");
    unsubscribe();
    setAssistantStatus("ready");

    expect(observed).toEqual(["listening", "speaking"]);
  });
});
