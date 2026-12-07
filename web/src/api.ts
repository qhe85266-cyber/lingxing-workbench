export type Boot = {
  me: { id: string; name: string; role: string; title: string; role_label: string };
  workspace: { id: string; name: string; plan: string };
  quota: { total: number; used: number };
  tasks: TaskBrief[];
  experts: Expert[];
  skills: { id: string; name: string; who: string; detail: string }[];
  knowledge: { id: number; kind: string; title: string; body: string; published: number }[];
  layers: { id: string; name: string; owner: string; body: string }[];
  providers: Provider[];
  members: { id: string; name: string; role: string }[];
  reasons: { id: string; label: string }[];
  sources: { id: string; title: string; sku: string }[];
  roles: { id: string; name: string; title: string }[];
};

export type TaskBrief = {
  id: string;
  title: string;
  status: string;
  status_label: string;
  site: string;
  sku: string;
  created_at: number;
  model_cost: number;
  cohort: string;
  product_name?: string;
};

export type Expert = {
  id: string;
  name: string;
  platform: string;
  uses: number;
  can_start: boolean;
  duties: string[];
  custom?: boolean;
  sop?: string;
};

export type Provider = {
  id: string;
  vendor: string;
  model_name: string;
  tier: string;
  endpoint: string;
  secret_last4: string;
  tested: number;
  enabled: number;
  local_only: number;
};

export type TaskView = {
  task: {
    id: string;
    title: string;
    status: string;
    status_label: string;
    site: string;
    sku: string;
    expert_ids: string[];
    partial_edit_count: number;
    partial_at_submit: number | null;
    model_cost: number;
    active_seconds: number;
    first_pass: boolean | null;
    template_label: string;
    first_review_result: string | null;
  };
  cards: Card[];
  facts: Fact[];
  messages: { id: string; text: string; created_at: number }[];
  pending_facts: number;
};

export type Card = {
  id: string;
  expert_id: string;
  expert_name: string;
  type: string;
  status: string;
  payload: Record<string, unknown>;
  version: number;
  created_at: number;
};

export type Fact = {
  name: string;
  label: string;
  kind: string;
  erp: string;
  spec: string;
  value: string;
  forbid: number;
  acknowledged: number;
};

export function currentUser() {
  return localStorage.getItem("lx-user") || "chen";
}

export function setCurrentUser(id: string) {
  localStorage.setItem("lx-user", id);
}

async function call<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("X-Demo-User", currentUser());
  if (options.body) headers.set("Content-Type", "application/json");
  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const data = await res.json();
      detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
    } catch {
      /* 非 JSON 错误 */
    }
    throw new Error(detail);
  }
  const type = res.headers.get("content-type") || "";
  if (type.includes("sheet")) return (await res.blob()) as T;
  return res.json();
}

export const api = {
  boot: () => call<Boot>("/v1/bootstrap"),
  tasks: () => call<{ tasks: TaskBrief[] }>("/v1/tasks"),
  createTask: (body: unknown) => call<TaskView>("/v1/tasks", { method: "POST", body: JSON.stringify(body) }),
  task: (id: string) => call<TaskView>(`/v1/tasks/${id}`),
  confirm: (id: string, name: string, choice: string, value = "") =>
    call<TaskView>(`/v1/tasks/${id}/facts/${name}/confirm`, { method: "POST", body: JSON.stringify({ choice, value }) }),
  generate: (id: string) => call<TaskView>(`/v1/tasks/${id}/generate`, { method: "POST" }),
  partial: (id: string, body: unknown) => call<TaskView>(`/v1/tasks/${id}/partial`, { method: "POST", body: JSON.stringify(body) }),
  submit: (id: string) => call<TaskView>(`/v1/tasks/${id}/review/submit`, { method: "POST" }),
  back: (id: string) => call<TaskView>(`/v1/tasks/${id}/back`, { method: "POST" }),
  review: (id: string, body: unknown) => call<TaskView>(`/v1/tasks/${id}/review`, { method: "POST", body: JSON.stringify(body) }),
  finalize: (id: string) => call<TaskView>(`/v1/tasks/${id}/finalize`, { method: "POST" }),
  revoke: (id: string) => call<TaskView>(`/v1/tasks/${id}/finalize/revoke`, { method: "POST" }),
  exportErp: (id: string) => call<{ draft_id: string }>(`/v1/tasks/${id}/export`, { method: "POST", body: JSON.stringify({ channel: "erp" }) }),
  exportXlsx: (id: string) => call<Blob>(`/v1/tasks/${id}/export`, { method: "POST", body: JSON.stringify({ channel: "xlsx" }) }),
  activity: (id: string) => call(`/v1/tasks/${id}/activity`, { method: "POST" }),
  expert: (body: unknown) => call<{ experts: Expert[] }>("/v1/experts", { method: "POST", body: JSON.stringify(body) }),
  knowledge: (body: unknown) => call<{ knowledge: Boot["knowledge"] }>("/v1/knowledge", { method: "POST", body: JSON.stringify(body) }),
  testModel: (id: string, body: unknown) => call<{ message: string }>(`/v1/providers/${id}/test`, { method: "POST", body: JSON.stringify(body) }),
  member: (body: unknown) => call<{ members: Boot["members"] }>("/v1/members", { method: "POST", body: JSON.stringify(body) }),
  report: () => call<Report>("/v1/report"),
  reset: () => call("/v1/demo/reset", { method: "POST" }),
};

export type Report = {
  sets: number;
  avg_minutes: number;
  baseline_minutes: number;
  first_pass_rate: number;
  avg_model_cost: number;
  baseline_model_cost: number;
  model_cost_down: number;
  adoption: number;
  comprehensive_down: number;
  delivery_down: number;
  reasons: { id: string; label: string; count: number }[];
  advice: string;
  quota: { total: number; used: number };
  members: { id: string; name: string; role: string }[];
  note: string;
};
