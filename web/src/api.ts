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
  product: { sku: string; name: string; facts: Fact[] };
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
    task_type: string;
    product_name?: string;
    source_task_id: string | null;
    model_override: string | null;
    cohort: string;
    submitted_by: string | null;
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
  flow_events?: { id: number; name: string; payload: Record<string, unknown>; created_at: number }[];
  pending_facts: number;
  usages: Usage[];
  blocking_issues: { type: string; text: string; suggest: string; target?: string }[];
};

export type Usage = { node: string; tier: string; cost: number; retry_index: number; escalated: boolean };

export type SceneOption = { variant: number; label: string; url: string };

export type SceneOptions = {
  card_id: string;
  current_variant: number;
  options: SceneOption[];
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

export type EnterpriseDocument = { id: string; version: string; title: string; section: string; body: string };
export type EnterpriseResult = {
  answer: string; metric?: "orders" | "flows"; day?: string;
  chart?: { day: string; state: string; orders: number | null; flows: number | null; value: number | null }[];
  details?: { refund_id: string; order_id: string; success_at: string }[] | null;
  citations?: EnterpriseDocument[];
  query?: { sql: string; params: string[]; previous_params: string[]; detail_sql: string | null };
  watermark?: string; definition?: string; clarify?: string[];
};
export type EnterpriseView = {
  conversation: { id: string; owner: string; store: string; title: string; linked_task: string | null };
  clock: string;
  messages: { id: string; speaker: string; text: string; payload: EnterpriseResult; created_at: number }[];
};

export const api = {
  enterpriseRoute: (text: string) => call<{ route: "product" | "enterprise" | "clarify" }>(`/v1/enterprise/route?text=${encodeURIComponent(text)}`),
  enterpriseList: () => call<{ conversations: { id: string; title: string; linked_task: string | null }[] }>("/v1/enterprise/conversations"),
  enterpriseCreate: (text: string, linked_task?: string) => call<EnterpriseView>("/v1/enterprise/conversations", { method: "POST", body: JSON.stringify({ text, linked_task }) }),
  enterpriseView: (id: string) => call<EnterpriseView>(`/v1/enterprise/conversations/${id}`),
  enterpriseAsk: (id: string, text: string) => call<EnterpriseView>(`/v1/enterprise/conversations/${id}/messages`, { method: "POST", body: JSON.stringify({ text }) }),
  enterpriseSource: (doc: EnterpriseDocument) => call<EnterpriseDocument>(`/v1/enterprise/sources/${encodeURIComponent(doc.id)}/${encodeURIComponent(doc.version)}/${encodeURIComponent(doc.section)}`),
  boot: () => call<Boot>("/v1/bootstrap"),
  tasks: () => call<{ tasks: TaskBrief[] }>("/v1/tasks"),
  createTask: (body: unknown) => call<TaskView>("/v1/tasks", { method: "POST", body: JSON.stringify(body) }),
  task: (id: string) => call<TaskView>(`/v1/tasks/${id}`),
  confirm: (id: string, name: string, choice: string, value = "", message?: string) =>
    call<TaskView>(`/v1/tasks/${id}/facts/${name}/confirm`, { method: "POST", body: JSON.stringify({ choice, value, message }) }),
  generate: (id: string) => call<TaskView>(`/v1/tasks/${id}/generate`, { method: "POST" }),
  retry: (id: string) => call<TaskView>(`/v1/tasks/${id}/retry`, { method: "POST" }),
  sceneOptions: (id: string, cardId: string, signal: AbortSignal) =>
    call<SceneOptions>(`/v1/tasks/${id}/scene-options?card_id=${encodeURIComponent(cardId)}`, { signal }),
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
  session: {
    generated: number;
    qualified: number;
    first_pass_count: number;
    pending: number;
    first_pass_rate: number | null;
    total_cost: number;
    cost_per_qualified: number | null;
    retry_count: number;
    tasks: {
      id: string;
      title: string;
      sku: string;
      status_label: string;
      first_pass: boolean | null;
      initial: string;
      latest: string;
      rejections: string[];
      cost: number;
      calls: Usage[];
    }[];
  };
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
