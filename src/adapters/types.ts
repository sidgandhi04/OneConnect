import type { ProjectConfig } from "../types.js";

export type FileWriteMode =
  | "markers"
  | "replace"
  | "create-if-missing"
  | "json-merge";

export interface FileWrite {
  path: string;
  content: string;
  mode: FileWriteMode;
  markerStyle?: "html" | "hash";
  mergeJson?: (existing: Record<string, unknown>) => Record<string, unknown>;
  unmergeJson?: (
    existing: Record<string, unknown>,
  ) => Record<string, unknown> | null;
}

export interface AdapterContext {
  projectDir: string;
  config: ProjectConfig;
}

export interface DoctorCheck {
  name: string;
  status: "pass" | "warn" | "fail";
  detail: string;
  fix?: string;
}

export interface SetupNotice {
  status: "ready" | "action_required";
  message: string;
}

export interface Adapter {
  id: string;
  displayName: string;
  detect(projectDir: string): boolean;
  files(ctx: AdapterContext): FileWrite[];
  mcp?(ctx: AdapterContext): FileWrite[];
  doctor?(projectDir: string): DoctorCheck[];
  setupNotice?(ctx: AdapterContext, options: { mcp: boolean }): SetupNotice;
  status: "full" | "partial" | "manual";
  notes?: string;
}
