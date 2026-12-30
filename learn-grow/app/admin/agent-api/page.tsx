"use client";

import React, { useEffect, useState, useCallback } from "react";
import axios from "axios";
import Cookies from "js-cookie";
import { toast } from "react-toastify";
import {
  Button,
  Card,
  CardBody,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  Spinner,
  Switch,
  Tab,
  Tabs,
  useDisclosure,
} from "@nextui-org/react";
import {
  Activity,
  Bot,
  CalendarClock,
  CheckCircle2,
  Copy,
  FileCode2,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  Webhook,
} from "lucide-react";
import { API_CONFIG } from "@/config/apiConfig";

interface AgentKeyItem {
  _id: string;
  name: string;
  keyPrefix: string;
  environment: "live" | "staging";
  scopes: string[];
  isActive: boolean;
  revokedAt?: string | null;
  lastUsedAt?: string | null;
  usageCount: number;
  notes?: string;
  createdAt: string;
}

interface AgentWebhookItem {
  _id: string;
  name: string;
  url: string;
  secretPrefix: string;
  events: string[];
  environment: "live" | "staging" | "all";
  onlyAgentOrders: boolean;
  isActive: boolean;
  lastDeliveryAt?: string | null;
  lastStatusCode?: number | null;
  lastError?: string;
  failureCount: number;
}

interface AuditLogItem {
  _id: string;
  keyName?: string;
  keyPrefix?: string;
  environment?: string;
  action: string;
  method: string;
  path: string;
  statusCode: number;
  orderId?: string | null;
  trialBookingId?: string | null;
  targetEmail?: string;
  idempotencyKey?: string;
  isDuplicate?: boolean;
  isTest?: boolean;
  ipAddress?: string;
  durationMs?: number;
  errorMessage?: string;
  createdAt: string;
}

interface TrialSlotItem {
  _id: string;
  label?: string;
  startAt: string;
  endAt: string;
  program: string;
  capacity: number;
  bookedCount: number;
  instructorName?: string;
}

interface AgentLeadItem {
  _id: string;
  channelCustomerId?: string;
  source: string;
  parentName?: string;
  parentPhone: string;
  email?: string;
  studentName?: string;
  studentAgeOrClass?: string;
  courseKey?: string;
  intent?: string;
  stage?: string;
  isTest?: boolean;
  createdAt: string;
}

interface StagingOrderItem {
  _id: string;
  paymentStatus: "pending" | "approved" | "rejected";
  price: number;
  couponCode?: string;
  transactionId?: string;
  senderNumber?: string;
  studentDetails?: {
    studentName?: string;
    studentAgeOrClass?: string;
    parentPhone?: string;
    parentEmail?: string;
  };
  courseId?: { title?: string };
  comboId?: { name?: string };
  createdAt: string;
}

export default function AdminAgentApiPage() {
  const [selectedTab, setSelectedTab] = useState("keys");
  const [loading, setLoading] = useState(true);
  const [keys, setKeys] = useState<AgentKeyItem[]>([]);
  const [webhooks, setWebhooks] = useState<AgentWebhookItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [trialSlots, setTrialSlots] = useState<TrialSlotItem[]>([]);
  const [stagingOrders, setStagingOrders] = useState<StagingOrderItem[]>([]);
  const [agentLeads, setAgentLeads] = useState<AgentLeadItem[]>([]);

  // One-time secret display state
  const [revealedSecret, setRevealedSecret] = useState<{
    title: string;
    value: string;
    subtitle: string;
  } | null>(null);

  // Create key modal
  const keyModal = useDisclosure();
  const [newKeyName, setNewKeyName] = useState("WhatsApp AI Agent (Vercel)");
  const [newKeyEnv, setNewKeyEnv] = useState<"live" | "staging">("live");
  const [newKeyNotes, setNewKeyNotes] = useState("");
  const [submittingKey, setSubmittingKey] = useState(false);

  // Create webhook modal
  const webhookModal = useDisclosure();
  const [whName, setWhName] = useState("WhatsApp Agent Order Webhook");
  const [whUrl, setWhUrl] = useState("");
  const [whEnv, setWhEnv] = useState<"all" | "live" | "staging">("all");
  const [whOnlyAgent, setWhOnlyAgent] = useState(true);
  const [submittingWebhook, setSubmittingWebhook] = useState(false);

  // Trial slot form
  const [slotStart, setSlotStart] = useState("");
  const [slotProgram, setSlotProgram] = useState<"any" | "python" | "robotics">("any");
  const [slotCapacity, setSlotCapacity] = useState("1");
  const [slotInstructor, setSlotInstructor] = useState("");
  const [slotLabel, setSlotLabel] = useState("");

  const getHeaders = () => {
    const token =
      Cookies.get("accessToken") ||
      (typeof window !== "undefined" ? localStorage.getItem("token") : "") ||
      "";
    return { Authorization: `Bearer ${token}` };
  };

  const apiBase = `${API_CONFIG.BASE_URL}/agent/admin`;

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const headers = getHeaders();
      const [kRes, wRes, lRes, sRes, oRes, leadsRes] = await Promise.all([
        axios.get(`${apiBase}/keys`, { headers }),
        axios.get(`${apiBase}/webhooks`, { headers }),
        axios.get(`${apiBase}/audit-logs?limit=50`, { headers }),
        axios.get(`${apiBase}/trial-slots`, { headers }),
        axios.get(`${apiBase}/staging-orders`, { headers }),
        axios.get(`${apiBase}/leads`, { headers }),
      ]);
      setKeys(kRes.data?.data || []);
      setWebhooks(wRes.data?.data || []);
      setAuditLogs(lRes.data?.data || []);
      setTrialSlots(sRes.data?.data || []);
      setStagingOrders(oRes.data?.data || []);
      setAgentLeads(leadsRes.data?.data || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load Agent API console");
    } finally {
      setLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleCopy = (val: string, label = "Copied") => {
    navigator.clipboard.writeText(val);
    toast.success(label);
  };

  const handleCreateKey = async () => {
    if (!newKeyName.trim()) {
      toast.error("Key name is required");
      return;
    }
    setSubmittingKey(true);
    try {
      const res = await axios.post(
        `${apiBase}/keys`,
        { name: newKeyName.trim(), environment: newKeyEnv, notes: newKeyNotes.trim() },
        { headers: getHeaders() }
      );
      const rawKey = res.data?.data?.rawKey;
      if (rawKey) {
        setRevealedSecret({
          title: `New ${newKeyEnv.toUpperCase()} Bearer Key Created`,
          value: rawKey,
          subtitle: "Copy this Bearer token now into Vercel env (WEBSITE_API_TOKEN). For security, it will never be displayed again.",
        });
      }
      keyModal.onClose();
      setNewKeyNotes("");
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to create key");
    } finally {
      setSubmittingKey(false);
    }
  };

  const handleRotateKey = async (id: string) => {
    if (!confirm("Rotate this API key? The old key will stop working immediately.")) return;
    try {
      const res = await axios.post(`${apiBase}/keys/${id}/rotate`, {}, { headers: getHeaders() });
      const rawKey = res.data?.data?.rawKey;
      if (rawKey) {
        setRevealedSecret({
          title: "Rotated Bearer Key",
          value: rawKey,
          subtitle: "Old key revoked immediately. Update WEBSITE_API_TOKEN with this new key.",
        });
      }
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to rotate key");
    }
  };

  const handleToggleKey = async (id: string) => {
    try {
      await axios.patch(`${apiBase}/keys/${id}/toggle`, {}, { headers: getHeaders() });
      toast.success("Key status updated");
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to toggle key");
    }
  };

  const handleRevokeKey = async (id: string) => {
    if (!confirm("Permanently revoke this API key? This cannot be undone.")) return;
    try {
      await axios.delete(`${apiBase}/keys/${id}`, { headers: getHeaders() });
      toast.success("Key revoked permanently");
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to revoke key");
    }
  };

  const handleCreateWebhook = async () => {
    if (!whUrl.trim()) {
      toast.error("Webhook URL is required");
      return;
    }
    setSubmittingWebhook(true);
    try {
      const res = await axios.post(
        `${apiBase}/webhooks`,
        {
          name: whName.trim() || "WhatsApp Agent Webhook",
          url: whUrl.trim(),
          environment: whEnv,
          onlyAgentOrders: whOnlyAgent,
          events: ["order.verified", "order.rejected"],
        },
        { headers: getHeaders() }
      );
      const secret = res.data?.data?.signingSecret;
      if (secret) {
        setRevealedSecret({
          title: "Webhook HMAC Signing Secret",
          value: secret,
          subtitle: "Use this HMAC-SHA256 secret to verify X-LearnGrow-Signature on webhook deliveries. It will not be shown again.",
        });
      }
      webhookModal.onClose();
      setWhUrl("");
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to create webhook");
    } finally {
      setSubmittingWebhook(false);
    }
  };

  const handleToggleWebhook = async (id: string) => {
    try {
      await axios.patch(`${apiBase}/webhooks/${id}/toggle`, {}, { headers: getHeaders() });
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update webhook");
    }
  };

  const handleDeleteWebhook = async (id: string) => {
    if (!confirm("Delete this webhook endpoint?")) return;
    try {
      await axios.delete(`${apiBase}/webhooks/${id}`, { headers: getHeaders() });
      toast.success("Webhook deleted");
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to delete webhook");
    }
  };

  const handleTestWebhook = async (id: string) => {
    try {
      const res = await axios.post(`${apiBase}/webhooks/${id}/test`, { event: "order.verified" }, { headers: getHeaders() });
      toast.success(res.data?.message || "Test webhook sent!");
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Webhook test failed");
      fetchAll();
    }
  };

  const handleCreateSlot = async () => {
    if (!slotStart) {
      toast.error("Select slot start date & time");
      return;
    }
    try {
      await axios.post(
        `${apiBase}/trial-slots`,
        {
          startAt: new Date(slotStart).toISOString(),
          program: slotProgram,
          capacity: Number(slotCapacity) || 1,
          instructorName: slotInstructor.trim(),
          label: slotLabel.trim(),
        },
        { headers: getHeaders() }
      );
      toast.success("Verified trial slot added");
      setSlotStart("");
      setSlotLabel("");
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to create trial slot");
    }
  };

  const handleDeleteSlot = async (id: string) => {
    try {
      await axios.delete(`${apiBase}/trial-slots/${id}`, { headers: getHeaders() });
      toast.success("Slot removed");
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to remove slot");
    }
  };

  const handleDecideStagingOrder = async (id: string, action: "approve" | "reject") => {
    try {
      await axios.post(`${apiBase}/staging-orders/${id}/decide`, { action }, { headers: getHeaders() });
      toast.success(`Staging order ${action === "approve" ? "approved & webhook fired" : "rejected & webhook fired"}`);
      fetchAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to process staging order");
    }
  };

  const publicApiBase = API_CONFIG.BASE_URL.replace(/\/$/, "");

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md">
            <Bot className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900">
              Agent API &amp; Webhooks Console
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Manage scoped Bearer API keys, outbound HMAC webhooks, real trial slots, staging test orders, and audit logs for the WhatsApp AI agent.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="flat"
            startContent={<RefreshCw className="w-4 h-4" />}
            onPress={fetchAll}
            isDisabled={loading}
          >
            Refresh
          </Button>
          <Button
            size="sm"
            color="primary"
            startContent={<Plus className="w-4 h-4" />}
            onPress={keyModal.onOpen}
            className="font-bold"
          >
            New API Key
          </Button>
        </div>
      </div>

      {/* Setup Attention Banner when trial slots or webhooks are empty */}
      {!loading && (trialSlots.length === 0 || webhooks.length === 0) && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 text-xs sm:text-sm text-blue-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="font-bold">Agent Setup Checklist:</p>
            <ul className="list-disc pl-4 space-y-0.5 text-xs">
              {trialSlots.length === 0 && (
                <li>
                  <strong>0 Trial Slots</strong> configured — add confirmed instructor slots in <em>Staging &amp; Trial Slots</em> so <code>GET /api/agent/trial-slots</code> returns real bookable times.
                </li>
              )}
              {webhooks.length === 0 && (
                <li>
                  <strong>0 Webhooks</strong> registered — add your Vercel agent callback URL in <em>Signed Webhooks</em> so the agent is notified immediately when orders are manually verified or rejected.
                </li>
              )}
            </ul>
          </div>
          <div className="flex gap-2 shrink-0">
            {trialSlots.length === 0 && (
              <Button size="sm" color="primary" variant="flat" onPress={() => setSelectedTab("staging")}>
                Add Trial Slots
              </Button>
            )}
            {webhooks.length === 0 && (
              <Button size="sm" color="secondary" variant="flat" onPress={webhookModal.onOpen}>
                Add Webhook
              </Button>
            )}
          </div>
        </div>
      )}

      {/* One-time secret banner */}
      {revealedSecret && (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 sm:p-5 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-900 font-extrabold text-sm">
              <ShieldAlert className="w-5 h-5 text-amber-600" />
              <span>{revealedSecret.title}</span>
            </div>
            <Button size="sm" variant="light" onPress={() => setRevealedSecret(null)}>
              Dismiss
            </Button>
          </div>
          <p className="text-xs text-amber-800">{revealedSecret.subtitle}</p>
          <div className="flex items-center gap-2 bg-white border border-amber-300 rounded-xl p-2.5">
            <code className="text-xs sm:text-sm font-mono font-bold text-slate-900 break-all flex-1">
              {revealedSecret.value}
            </code>
            <Button
              size="sm"
              color="warning"
              startContent={<Copy className="w-3.5 h-3.5" />}
              onPress={() => handleCopy(revealedSecret.value, "Secret copied to clipboard")}
              className="font-bold shrink-0"
            >
              Copy
            </Button>
          </div>
        </div>
      )}

      <Tabs
        selectedKey={selectedTab}
        onSelectionChange={(k) => setSelectedTab(String(k))}
        color="primary"
        variant="underlined"
        classNames={{
          tabList: "border-b border-slate-200 w-full overflow-x-auto",
        }}
      >
        {/* TAB 1: API KEYS */}
        <Tab
          key="keys"
          title={
            <div className="flex items-center gap-2 font-bold">
              <KeyRound className="w-4 h-4" />
              <span>API Keys ({keys.length})</span>
            </div>
          }
        >
          <div className="pt-4 space-y-3">
            {loading ? (
              <div className="py-12 flex justify-center"><Spinner /></div>
            ) : keys.length === 0 ? (
              <Card><CardBody className="p-8 text-center text-slate-500 text-sm">No API keys created yet. Click <strong>New API Key</strong> to create a Live or Staging Bearer token.</CardBody></Card>
            ) : (
              keys.map((k) => (
                <Card key={k._id} className="border border-slate-200 shadow-none">
                  <CardBody className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">{k.name}</span>
                        <Chip
                          size="sm"
                          color={k.environment === "staging" ? "warning" : "primary"}
                          variant="flat"
                          className="font-bold uppercase text-[10px]"
                        >
                          {k.environment}
                        </Chip>
                        <Chip
                          size="sm"
                          color={k.revokedAt ? "danger" : k.isActive ? "success" : "default"}
                          variant="dot"
                          className="text-xs font-semibold"
                        >
                          {k.revokedAt ? "Revoked" : k.isActive ? "Active" : "Disabled"}
                        </Chip>
                      </div>
                      <div className="text-xs text-slate-500 font-mono flex flex-wrap gap-3">
                        <span>Prefix: <strong className="text-slate-700">{k.keyPrefix}••••••••</strong></span>
                        <span>Calls: <strong>{k.usageCount || 0}</strong></span>
                        <span>Last used: {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never"}</span>
                      </div>
                      {k.notes && <p className="text-xs text-slate-500">{k.notes}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!k.revokedAt && (
                        <>
                          <Switch
                            size="sm"
                            isSelected={k.isActive}
                            onValueChange={() => handleToggleKey(k._id)}
                          >
                            <span className="text-xs font-semibold">{k.isActive ? "Enabled" : "Paused"}</span>
                          </Switch>
                          <Button
                            size="sm"
                            variant="flat"
                            color="primary"
                            startContent={<RefreshCw className="w-3.5 h-3.5" />}
                            onPress={() => handleRotateKey(k._id)}
                          >
                            Rotate
                          </Button>
                          <Button
                            size="sm"
                            variant="flat"
                            color="danger"
                            startContent={<Trash2 className="w-3.5 h-3.5" />}
                            onPress={() => handleRevokeKey(k._id)}
                          >
                            Revoke
                          </Button>
                        </>
                      )}
                    </div>
                  </CardBody>
                </Card>
              ))
            )}
          </div>
        </Tab>

        {/* TAB 2: WEBHOOKS */}
        <Tab
          key="webhooks"
          title={
            <div className="flex items-center gap-2 font-bold">
              <Webhook className="w-4 h-4" />
              <span>Signed Webhooks ({webhooks.length})</span>
            </div>
          }
        >
          <div className="pt-4 space-y-4">
            <div className="flex justify-between items-center">
              <p className="text-xs text-slate-600">
                Learn &amp; Grow signs every POST with <code>X-LearnGrow-Signature: sha256=HMAC(secret, &quot;timestamp.rawBody&quot;)</code> when orders are manually verified or rejected in Admin.
              </p>
              <Button size="sm" color="primary" startContent={<Plus className="w-4 h-4" />} onPress={webhookModal.onOpen}>
                Add Webhook
              </Button>
            </div>
            {webhooks.length === 0 ? (
              <Card><CardBody className="p-8 text-center text-slate-500 text-sm">No webhooks registered yet.</CardBody></Card>
            ) : (
              webhooks.map((wh) => (
                <Card key={wh._id} className="border border-slate-200 shadow-none">
                  <CardBody className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">{wh.name}</span>
                        <Chip size="sm" variant="flat" className="text-[10px] uppercase font-bold">
                          {wh.environment}
                        </Chip>
                        {wh.onlyAgentOrders && (
                          <Chip size="sm" color="secondary" variant="flat" className="text-[10px] font-bold">
                            Agent Orders Only
                          </Chip>
                        )}
                      </div>
                      <p className="text-xs font-mono text-blue-700 break-all">{wh.url}</p>
                      <div className="text-xs text-slate-500 flex flex-wrap gap-3">
                        <span>Secret: <code>{wh.secretPrefix}••••</code></span>
                        <span>Last HTTP: <strong>{wh.lastStatusCode ?? "—"}</strong></span>
                        {wh.lastError && <span className="text-rose-600">Error: {wh.lastError}</span>}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Switch size="sm" isSelected={wh.isActive} onValueChange={() => handleToggleWebhook(wh._id)} />
                      <Button size="sm" variant="flat" color="success" startContent={<Send className="w-3.5 h-3.5" />} onPress={() => handleTestWebhook(wh._id)}>
                        Test Ping
                      </Button>
                      <Button size="sm" variant="flat" color="danger" isIconOnly onPress={() => handleDeleteWebhook(wh._id)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </CardBody>
                </Card>
              ))
            )}
          </div>
        </Tab>

        {/* TAB 3: STAGING TEST & TRIAL SLOTS */}
        <Tab
          key="staging"
          title={
            <div className="flex items-center gap-2 font-bold">
              <CalendarClock className="w-4 h-4" />
              <span>Staging &amp; Trial Slots</span>
            </div>
          }
        >
          <div className="pt-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Real Verified Trial Slots */}
            <Card className="border border-slate-200 shadow-none">
              <CardBody className="p-4 space-y-4">
                <h3 className="font-bold text-slate-900 text-sm">Real Verified Trial Slots (GET /api/agent/trial-slots)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    type="datetime-local"
                    label="Start Time"
                    size="sm"
                    value={slotStart}
                    onChange={(e) => setSlotStart(e.target.value)}
                  />
                  <Select
                    label="Program"
                    size="sm"
                    selectedKeys={[slotProgram]}
                    onChange={(e) => setSlotProgram((e.target.value as any) || "any")}
                  >
                    <SelectItem key="any" value="any">Any Course</SelectItem>
                    <SelectItem key="python" value="python">Python &amp; AI</SelectItem>
                    <SelectItem key="robotics" value="robotics">Junior Robotics</SelectItem>
                  </Select>
                  <Input
                    type="number"
                    label="Capacity"
                    size="sm"
                    value={slotCapacity}
                    onChange={(e) => setSlotCapacity(e.target.value)}
                  />
                  <Input
                    label="Instructor Name (optional)"
                    size="sm"
                    value={slotInstructor}
                    onChange={(e) => setSlotInstructor(e.target.value)}
                  />
                </div>
                <Button size="sm" color="primary" onPress={handleCreateSlot} startContent={<Plus className="w-4 h-4" />}>
                  Add Confirmed Slot
                </Button>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {trialSlots.length === 0 ? (
                    <p className="text-xs text-slate-500">No confirmed slots configured — agent returns empty list and falls back to pending schedule.</p>
                  ) : (
                    trialSlots.map((s) => (
                      <div key={s._id} className="flex items-center justify-between border border-slate-200 rounded-xl p-2.5 text-xs">
                        <div>
                          <p className="font-bold text-slate-800">{new Date(s.startAt).toLocaleString()} ({s.program})</p>
                          <p className="text-slate-500">Booked: {s.bookedCount}/{s.capacity} {s.instructorName ? `• ${s.instructorName}` : ""}</p>
                        </div>
                        <Button size="sm" variant="light" color="danger" isIconOnly onPress={() => handleDeleteSlot(s._id)}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </CardBody>
            </Card>

            {/* Staging Test Orders */}
            <Card className="border border-slate-200 shadow-none">
              <CardBody className="p-4 space-y-3">
                <h3 className="font-bold text-slate-900 text-sm">Staging Test Orders (Sandbox Verification)</h3>
                <p className="text-xs text-slate-500">
                  Orders placed using a <strong>Staging</strong> API key appear here with <code>isTest=true</code>. Approve or Reject to test your live HMAC webhook delivery without affecting live revenue or sending customer email alerts.
                </p>
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {stagingOrders.length === 0 ? (
                    <p className="text-xs text-slate-500">No staging orders yet.</p>
                  ) : (
                    stagingOrders.map((o) => (
                      <div key={o._id} className="border border-slate-200 rounded-xl p-3 text-xs space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900">
                            {o.studentDetails?.studentName || "Test Student"} — ৳{o.price}
                          </span>
                          <Chip
                            size="sm"
                            color={o.paymentStatus === "approved" ? "success" : o.paymentStatus === "rejected" ? "danger" : "warning"}
                            variant="flat"
                          >
                            {o.paymentStatus}
                          </Chip>
                        </div>
                        <p className="text-slate-500">
                          {o.courseId?.title || o.comboId?.name || "Order"} • TrxID: <code>{o.transactionId}</code> • {o.couponCode || "No coupon"}
                        </p>
                        {o.paymentStatus === "pending" && (
                          <div className="flex gap-2">
                            <Button size="sm" color="success" variant="flat" onPress={() => handleDecideStagingOrder(o._id, "approve")}>
                              Approve (Fire Webhook)
                            </Button>
                            <Button size="sm" color="danger" variant="flat" onPress={() => handleDecideStagingOrder(o._id, "reject")}>
                              Reject (Fire Webhook)
                            </Button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </CardBody>
            </Card>
          </div>
        </Tab>

        {/* TAB 4: AUDIT LOGS */}
        <Tab
          key="audit"
          title={
            <div className="flex items-center gap-2 font-bold">
              <Activity className="w-4 h-4" />
              <span>Audit Log ({auditLogs.length})</span>
            </div>
          }
        >
          <div className="pt-4">
            <Card className="border border-slate-200 shadow-none">
              <CardBody className="p-0 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th className="p-3">Time</th>
                      <th className="p-3">Key / Env</th>
                      <th className="p-3">Action</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Order / Resource</th>
                      <th className="p-3">IP / Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log._id} className="hover:bg-slate-50/80">
                        <td className="p-3 whitespace-nowrap text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="p-3">
                          <div className="font-semibold text-slate-800">{log.keyName || "System"}</div>
                          <div className="font-mono text-[10px] text-slate-500">
                            {log.keyPrefix || "—"} • {log.environment || "live"}
                          </div>
                        </td>
                        <td className="p-3 font-mono font-semibold text-slate-800">
                          {log.action}
                          {log.isDuplicate && (
                            <Chip size="sm" variant="flat" color="secondary" className="ml-1.5 text-[10px]">
                              replay
                            </Chip>
                          )}
                        </td>
                        <td className="p-3">
                          <Chip
                            size="sm"
                            color={log.statusCode >= 400 ? "danger" : "success"}
                            variant="flat"
                            className="font-mono font-bold"
                          >
                            {log.statusCode}
                          </Chip>
                        </td>
                        <td className="p-3 font-mono text-[11px] text-slate-600">
                          {log.orderId || log.trialBookingId || log.targetEmail || "—"}
                          {log.errorMessage && (
                            <p className="text-rose-600 truncate max-w-xs">{log.errorMessage}</p>
                          )}
                        </td>
                        <td className="p-3 text-slate-500 whitespace-nowrap">
                          {log.ipAddress || "—"} • {log.durationMs || 0}ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardBody>
            </Card>
          </div>
        </Tab>

        {/* TAB 4b: AGENT LEADS */}
        <Tab
          key="leads"
          title={
            <div className="flex items-center gap-2 font-bold">
              <Bot className="w-4 h-4" />
              <span>Agent Leads ({agentLeads.length})</span>
            </div>
          }
        >
          <div className="pt-4">
            <Card className="border border-slate-200 shadow-none">
              <CardBody className="p-0 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th className="p-3">Time</th>
                      <th className="p-3">Parent / Phone</th>
                      <th className="p-3">Student / Age</th>
                      <th className="p-3">Course / Intent</th>
                      <th className="p-3">Stage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {agentLeads.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-slate-500">
                          No leads posted via POST /api/agent/leads yet.
                        </td>
                      </tr>
                    ) : (
                      agentLeads.map((lead) => (
                        <tr key={lead._id} className="hover:bg-slate-50/80">
                          <td className="p-3 whitespace-nowrap text-slate-500">
                            {new Date(lead.createdAt).toLocaleString()}
                          </td>
                          <td className="p-3">
                            <div className="font-semibold text-slate-900">{lead.parentName || "WhatsApp Parent"}</div>
                            <div className="font-mono text-[11px] text-slate-600">{lead.parentPhone}</div>
                            {lead.email && <div className="text-[11px] text-slate-500">{lead.email}</div>}
                          </td>
                          <td className="p-3">
                            <div>{lead.studentName || "—"}</div>
                            <div className="text-[11px] text-slate-500">{lead.studentAgeOrClass || ""}</div>
                          </td>
                          <td className="p-3">
                            <div>{lead.courseKey || "—"}</div>
                            <div className="text-[11px] text-slate-500">{lead.intent || "inquiry"}</div>
                          </td>
                          <td className="p-3">
                            <Chip size="sm" variant="flat" color={lead.isTest ? "warning" : "primary"}>
                              {lead.stage || "new"} {lead.isTest ? "(test)" : ""}
                            </Chip>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardBody>
            </Card>
          </div>
        </Tab>

        {/* TAB 5: API DOCS */}
        <Tab
          key="docs"
          title={
            <div className="flex items-center gap-2 font-bold">
              <FileCode2 className="w-4 h-4" />
              <span>API Docs</span>
            </div>
          }
        >
          <div className="pt-4 space-y-4">
            <Card className="border border-slate-200 shadow-none">
              <CardBody className="p-5 space-y-4 text-xs sm:text-sm text-slate-700">
                <div className="flex items-center gap-2 text-slate-900 font-black text-base">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <span>Base URL &amp; Authentication</span>
                </div>
                <pre className="bg-slate-900 text-slate-100 p-3.5 rounded-xl overflow-x-auto text-xs font-mono">
{`Canonical Base URL: https://learnandgrow.io/api/agent
(Compatibility alias also active at https://learnandgrow.io/api/v1/agent)

Headers:
  Authorization: Bearer lg_agt_live_...   (or lg_agt_test_... for Staging)
  Content-Type: application/json
  Idempotency-Key: <deterministic-sha256-or-uuid>   (on POST requests)

Rate Limit: 120 requests / minute per API key
Pricing & Schedule Rules (Server-Side Verified):
  - Python & AI: 48 Hours (2 classes/week, 2 hrs/class) | BDT 1,799 -> NEWYEAR200: BDT 1,599
  - Junior Robotics: 64 Hours (2 classes/week, 2 hrs/class) | BDT 2,099 -> NEWYEAR200: BDT 1,899
  - Robotics KIT Bundle: BDT 5,799 -> NEWYEAR200: BDT 5,599 (Free Delivery)
  - Upcoming Batch Start: 10 Jan 2027 (max 15 students)
  - bKash Payment Number: 01917046911 (WhatsApp +8801706276447 is NOT a payment number)
  - Staging Test Coupon (staging keys only): AGENTTEST100`}
                </pre>

                <h4 className="font-bold text-slate-900">Endpoints Summary</h4>
                <pre className="bg-slate-900 text-slate-100 p-3.5 rounded-xl overflow-x-auto text-xs font-mono">
{`GET  /api/agent/courses                  Live courses, prices, NEWYEAR200 discount, 48h/64h duration, batchStart (10 Jan 2027), seatsLeft, teacher
GET  /api/agent/batches                  Live active batches (seatsLeft, startDate, schedule)
GET  /api/agent/trial-slots              Confirmed real trial slots only (?program= / ?course_id=, empty [] if none scheduled)
GET  /api/agent/faqs                     Verified bilingual FAQs (?category= / ?q=)
GET  /api/agent/coupons                  Active coupons + discount rules
POST /api/agent/coupons/validate         Validate coupon against course/bundle server-side
GET  /api/agent/leads                    Recent agent/trial/checkout leads
POST /api/agent/leads                    Capture WhatsApp agent lead (idempotent)
POST /api/agent/trial-bookings           Create trial lead (idempotent, status="pending_schedule")
POST /api/agent/orders                   Create order in "payment_pending_manual_verification" (duplicate TrxID protected)
GET  /api/agent/orders/:id               Lookup order verification & enrolment status
POST /api/agent/accounts                 Create student account once (returns temporary_password + must_change_password: true)
POST /api/agent/enrolments               Enrol account in course/bundle ONLY when order paymentStatus === "approved"`}
                </pre>

                <h4 className="font-bold text-slate-900">Outbound Webhook HMAC Verification (Node.js)</h4>
                <pre className="bg-slate-900 text-slate-100 p-3.5 rounded-xl overflow-x-auto text-xs font-mono">
{`const crypto = require("crypto");

function verifyLearnGrowWebhook(req, signingSecret) {
  const ts = req.headers["x-learngrow-timestamp"];
  const sig = req.headers["x-learngrow-signature"]; // "sha256=..."
  const rawBody = req.rawBody; // raw UTF-8 string
  const expected = "sha256=" + crypto
    .createHmac("sha256", signingSecret)
    .update(\`\${ts}.\${rawBody}\`)
    .digest("hex");
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}`}
                </pre>
              </CardBody>
            </Card>
          </div>
        </Tab>
      </Tabs>

      {/* Create Key Modal */}
      <Modal isOpen={keyModal.isOpen} onOpenChange={keyModal.onOpenChange}>
        <ModalContent>
          <ModalHeader className="font-bold">Create Agent API Key</ModalHeader>
          <ModalBody className="space-y-3">
            <Input
              label="Key Name"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="e.g. Vercel WhatsApp Agent Production"
            />
            <Select
              label="Environment"
              selectedKeys={[newKeyEnv]}
              onChange={(e) => setNewKeyEnv((e.target.value as "live" | "staging") || "live")}
            >
              <SelectItem key="live" value="live">Live (Production Orders &amp; Emails)</SelectItem>
              <SelectItem key="staging" value="staging">Staging (Test Orders Marked isTest=true)</SelectItem>
            </Select>
            <Input
              label="Notes (optional)"
              value={newKeyNotes}
              onChange={(e) => setNewKeyNotes(e.target.value)}
            />
          </ModalBody>
          <ModalFooter>
            <Button variant="flat" onPress={keyModal.onClose}>Cancel</Button>
            <Button color="primary" onPress={handleCreateKey} isLoading={submittingKey}>Generate Key</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Create Webhook Modal */}
      <Modal isOpen={webhookModal.isOpen} onOpenChange={webhookModal.onOpenChange}>
        <ModalContent>
          <ModalHeader className="font-bold">Register Agent Webhook</ModalHeader>
          <ModalBody className="space-y-3">
            <Input
              label="Webhook Name"
              value={whName}
              onChange={(e) => setWhName(e.target.value)}
            />
            <Input
              label="HTTPS Callback URL"
              value={whUrl}
              onChange={(e) => setWhUrl(e.target.value)}
              placeholder="https://learn-grow-agent.vercel.app/webhook/order-status"
            />
            <Select
              label="Environment Filter"
              selectedKeys={[whEnv]}
              onChange={(e) => setWhEnv((e.target.value as any) || "all")}
            >
              <SelectItem key="all" value="all">All Orders</SelectItem>
              <SelectItem key="live" value="live">Live Orders Only</SelectItem>
              <SelectItem key="staging" value="staging">Staging Test Orders Only</SelectItem>
            </Select>
            <Switch isSelected={whOnlyAgent} onValueChange={setWhOnlyAgent} size="sm">
              Fire only for orders created by the WhatsApp Agent
            </Switch>
          </ModalBody>
          <ModalFooter>
            <Button variant="flat" onPress={webhookModal.onClose}>Cancel</Button>
            <Button color="primary" onPress={handleCreateWebhook} isLoading={submittingWebhook}>Register</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
