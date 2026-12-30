import { getApiUrl, getAuthHeaders } from "@/lib/api";
import { useState } from "react";
import { AppLayout } from "@/components/layout";
import { getListAgentsQueryKey, useCreateAgent } from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getInitials } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Plus, Archive, ArchiveRestore, BadgeCheck } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useSupportUser } from "@/hooks/use-support-user";

type ManagedAgent = {
  id: number;
  name: string;
  email: string;
  role: string;
  department: string | null;
  avatarUrl?: string | null;
  isOnline?: boolean;
  openTicketCount?: number;
  isSalesperson: boolean;
  isArchived: boolean;
  createdAt: string;
};
const departmentOptions = [
  ["technical_support", "Technical Support"],
  ["software_support", "Software Support"],
  ["scheduling", "Scheduling"],
  ["administrators", "Administrators"],
  ["sales", "Sales"],
  ["accounts", "Accounts"],
] as const;

export default function AgentList() {
  const [open, setOpen] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "agent", department: "" });
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useSupportUser();
  const { data: agents, isLoading, error } = useQuery({
    queryKey: ["/api/agents/manage", user?.role, includeArchived],
    queryFn: async (): Promise<ManagedAgent[]> => {
      const isAdmin = user?.role === "admin";
      const path = isAdmin
        ? `/api/agents/manage${includeArchived ? "?includeArchived=true" : ""}`
        : "/api/agents";
      const response = await fetch(getApiUrl(path), { headers: getAuthHeaders() });
      if (!response.ok) throw new Error("Could not load agent management data.");
      const rows = await response.json();
      return rows.map((agent: Omit<ManagedAgent, "isSalesperson" | "isArchived"> & Partial<Pick<ManagedAgent, "isSalesperson" | "isArchived">>) => ({
        ...agent,
        isSalesperson: agent.isSalesperson ?? false,
        isArchived: agent.isArchived ?? false,
      }));
    },
    enabled: Boolean(user),
  });
  const createAgent = useCreateAgent({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListAgentsQueryKey() });
        queryClient.invalidateQueries({ queryKey: ["/api/agents/manage"] });
        setForm({ name: "", email: "", role: "agent", department: "" });
        setOpen(false);
        toast({ title: "Agent added", description: "The new team member is ready to be assigned tickets." });
      },
      onError: () => toast({ title: "Could not add agent", description: "Check the required fields and try again.", variant: "destructive" }),
    },
  });

  const handleArchiveAgent = async (agentId: number, archived: boolean) => {
    const action = archived ? "restore" : "archive";
    const ok = window.confirm(`${action === "archive" ? "Archive" : "Restore"} this agent?`);
    if (!ok) return;

    try {
      const response = await fetch(getApiUrl(`/api/agents/${agentId}/${action === "archive" ? "archive" : "unarchive"}`), {
        method: "PATCH",
        headers: getAuthHeaders(),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body?.error || `Could not ${action} agent`);
      }
      await queryClient.invalidateQueries({ queryKey: ["/api/agents/manage"] });
      await queryClient.invalidateQueries({ queryKey: getListAgentsQueryKey() });
      toast({ title: archived ? "Agent restored" : "Agent archived" });
    } catch (error: any) {
      toast({ title: "Agent update failed", description: error?.message || "Could not update this agent.", variant: "destructive" });
    }
  };

  const handleSalespersonChange = async (agentId: number, isSalesperson: boolean) => {
    try {
      const response = await fetch(getApiUrl(`/api/agents/${agentId}/salesperson`), {
        method: "PATCH",
        headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ isSalesperson }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error || "Could not update SalesDesk access.");
      await queryClient.invalidateQueries({ queryKey: ["/api/agents/manage"] });
      toast({ title: isSalesperson ? "SalesDesk access enabled" : "SalesDesk access removed" });
    } catch (error) {
      toast({ title: "SalesDesk access update failed", description: error instanceof Error ? error.message : "Try again.", variant: "destructive" });
    }
  };

  const handleDepartmentChange = async (agentId: number, department: string) => {
    try {
      const response = await fetch(getApiUrl(`/api/agents/${agentId}/department`), {
        method: "PATCH",
        headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ department }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error || "Could not update the department.");
      await queryClient.invalidateQueries({ queryKey: ["/api/agents/manage"] });
      await queryClient.invalidateQueries({ queryKey: getListAgentsQueryKey() });
      toast({ title: "Department updated" });
    } catch (error) {
      toast({
        title: "Department update failed",
        description: error instanceof Error ? error.message : "Try again.",
        variant: "destructive",
      });
    }
  };

  const handlePresenceChange = async (agentId: number, isOnline: boolean) => {
    try {
      const response = await fetch(getApiUrl(`/api/agents/${agentId}`), {
        method: "PATCH",
        headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ isOnline }),
      });
      if (!response.ok) throw new Error("Could not update agent availability");
      queryClient.invalidateQueries({ queryKey: getListAgentsQueryKey() });
      toast({ title: isOnline ? "Agent marked online" : "Agent marked offline" });
    } catch (error) {
      toast({ title: "Availability update failed", description: error instanceof Error ? error.message : "Try again.", variant: "destructive" });
    }
  };

  return (
    <AppLayout>
      <div className="flex-1 space-y-4 p-8 pt-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-3xl font-bold tracking-tight">Agents</h2>
            <p className="text-muted-foreground">Create and manage the people who work your support queue.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {user?.role === "admin" && <Button variant="outline" onClick={() => setIncludeArchived((current) => !current)}>{includeArchived ? "Hide archived" : "Show archived"}</Button>}
            <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4" /> Add agent</Button>
          </div>
        </div>

        {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error instanceof Error ? error.message : "Could not load agents."}</p>}

        {isLoading ? (
          <div className="p-8 text-center text-muted-foreground">Loading agents...</div>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {agents?.map((agent) => (
              <Card key={agent.id} className="overflow-hidden">
                <div className="h-16 bg-muted"></div>
                <div className="px-6 relative">
                  <Avatar className="h-16 w-16 absolute -top-8 border-4 border-card">
                    {agent.avatarUrl && <AvatarImage src={agent.avatarUrl} alt={agent.name} />}
                    <AvatarFallback className="bg-primary/10 text-primary text-xl">
                      {getInitials(agent.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex justify-end pt-2">
                    <Badge variant={agent.isArchived ? "destructive" : agent.isOnline ? "default" : "secondary"} className={!agent.isArchived && agent.isOnline ? "bg-green-500 hover:bg-green-600 text-white" : ""}>
                      {agent.isArchived ? "Archived" : agent.isOnline ? "Online" : "Offline"}
                    </Badge>
                  </div>
                </div>
                <CardHeader className="pt-2 pb-2">
                  <CardTitle className="text-xl">{agent.name}</CardTitle>
                  <div className="text-sm text-muted-foreground">{agent.email}</div>
                </CardHeader>
                <CardContent>
                  <div className="flex justify-between items-center mt-4 pt-4 border-t border-border gap-3">
                    <div className="text-sm">
                      <span className="text-muted-foreground mr-2">Role:</span>
                      <span className="font-medium capitalize">{agent.role}</span>
                    </div>
                    <div className="text-sm">
                      <span className="text-muted-foreground mr-2">Open Tickets:</span>
                      <span className="font-medium">{agent.openTicketCount || 0}</span>
                    </div>
                  </div>
                  {agent.isSalesperson && <Badge className="mt-3"><BadgeCheck className="mr-1 h-3 w-3" /> SalesDesk enabled</Badge>}
                  {(user?.role === "admin" || user?.role === "supervisor") && !agent.isArchived ? (
                    <div className="mt-4 space-y-1">
                      <Label htmlFor={`agent-department-${agent.id}`}>Department</Label>
                      <Select
                        value={agent.department ?? "unassigned"}
                        onValueChange={(department) => void handleDepartmentChange(agent.id, department)}
                      >
                        <SelectTrigger id={`agent-department-${agent.id}`}><SelectValue placeholder="Select department" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="unassigned" disabled>Assign department</SelectItem>
                          {departmentOptions.map(([value, label]) => (
                            <SelectItem key={value} value={value}>{label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : <p className="mt-3 text-sm text-muted-foreground">Department: {departmentOptions.find(([value]) => value === agent.department)?.[1] ?? "Not assigned"}</p>}
                  <div className="mt-4 flex justify-end">
                    {!agent.isArchived && <Button variant="outline" size="sm" className="mr-2" onClick={() => void handlePresenceChange(agent.id, !agent.isOnline)}>
                      Mark {agent.isOnline ? "offline" : "online"}
                    </Button>}
                    {user?.role === "admin" && !agent.isArchived && <Button variant="outline" size="sm" className="mr-2" onClick={() => void handleSalespersonChange(agent.id, !agent.isSalesperson)}>
                      {agent.isSalesperson ? "Disable SalesDesk" : "Enable SalesDesk"}
                    </Button>}
                    {user?.role === "admin" && <Button variant={agent.isArchived ? "default" : "destructive"} size="sm" onClick={() => void handleArchiveAgent(agent.id, agent.isArchived)}>
                      {agent.isArchived ? <><ArchiveRestore className="mr-2 h-4 w-4" /> Restore</> : <><Archive className="mr-2 h-4 w-4" /> Archive</>}
                    </Button>}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Agent</DialogTitle>
            <DialogDescription>Invite a support team member by adding their name, email, and role.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label htmlFor="agent-name">Name *</Label>
              <Input id="agent-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Jordan Lee" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="agent-email">Email *</Label>
              <Input id="agent-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="jordan@example.com" />
            </div>
            <div className="grid gap-2">
              <Label>Role</Label>
              <Select value={form.role} onValueChange={(role) => setForm({ ...form, role })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="agent">Agent</SelectItem>
                  <SelectItem value="supervisor">Supervisor</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>Department *</Label>
              <Select value={form.department} onValueChange={(department) => setForm((current) => ({ ...current, department }))}>
                <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
                <SelectContent>
                  {departmentOptions.map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              disabled={createAgent.isPending || !form.name.trim() || !form.email.trim() || !form.department}
              onClick={() => createAgent.mutate({ data: { name: form.name.trim(), email: form.email.trim(), role: form.role as "agent" | "admin" | "supervisor", department: form.department as "technical_support" | "software_support" | "scheduling" | "administrators" | "sales" | "accounts" } })}
            >
              {createAgent.isPending ? "Adding..." : "Add agent"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
