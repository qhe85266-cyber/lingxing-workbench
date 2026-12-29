import { createContext, useContext } from "react";
import type { Boot } from "./api";

export const DEFAULT_SKU = "CH-03-BK";
export const CHARGER_FILES = ["CH-03-BK 规格书.pdf", "白底参考图.jpg"];

export type Draft = {
  text: string;
  enterpriseMode: boolean;
  sku: string | null;
  files: string[];
  taskType: "new_listing" | "localize";
  sourceId: string | null;
  experts: string[];
  designMode: boolean;
  override: string | null;
};

export type AppCtx = {
  boot: Boot;
  reload: () => Promise<void>;
  go: (path: string) => void;
  toast: (text: string) => void;
  draft: Draft;
  setDraft: (next: Draft) => void;
};

export const Ctx = createContext<AppCtx | null>(null);

export function useApp() {
  const value = useContext(Ctx);
  if (!value) throw new Error("context");
  return value;
}

export const emptyDraft = (): Draft => ({
  text: "",
  enterpriseMode: false,
  sku: null,
  files: [],
  taskType: "new_listing",
  sourceId: null,
  experts: ["fact", "copy", "design", "review"],
  designMode: false,
  override: null,
});

export function expertColor(id: string) {
  const map: Record<string, string> = {
    fact: "#8c4a3a",
    copy: "#3d6b58",
    design: "#a56b32",
    review: "#3f4f73",
    local: "#6a4d78",
  };
  return map[id] || "#6d584c";
}
