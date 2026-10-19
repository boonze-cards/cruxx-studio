"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Card,
  Input,
} from "@heroui/react";

type GateMode = "form" | "waiting" | "claiming" | "denied" | "expired" | "used";

interface GateRequest {
  token: string;
  code: string;
  expires_at: number;
}

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [shake, setShake] = useState(false);

  // Discord gate state machine
  const [gateMode, setGateMode] = useState<GateMode>("form");
  const [gateRequest, setGateRequest] = useState<GateRequest | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(0);
  const pollRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  async function claimSession(token: string) {
    setGateMode("claiming");
    try {
      const response = await fetch("/api/auth/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setGateError(data.error ?? "Could not finish claiming the session");
        setGateMode("expired");
        stopPolling();
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setGateError("Network error while claiming — start again");
      setGateMode("expired");
      stopPolling();
    }
  }

  function startPolling(loginRequest: GateRequest) {
    {
      stopPolling();
      pollRef.current = window.setInterval(async () => {
        try {
          const response = await fetch(
            `/api/auth/request?token=${encodeURIComponent(loginRequest.token)}`,
            { cache: "no-store" }
          );
          if (!response.ok) return; // transient — poll again
          const data = (await response.json()) as { status: string };
          if (data.status === "approved") {
            void claimSession(loginRequest.token);
            stopPolling();
          } else if (data.status === "denied") {
            stopPolling();
            setGateMode("denied");
          } else if (data.status === "claimed") {
            stopPolling();
            setGateError("This request was already used elsewhere");
            setGateMode("used");
          }
        } catch {
          /* network hiccup — poll continues */
        }
      }, 2000);
    }
  }

  useEffect(() => stopPolling, [stopPolling]);

  // Countdown for the waiting state — interval-driven so no state updates
  // happen synchronously inside the effect body.
  useEffect(() => {
    if (gateMode !== "waiting" || !gateRequest) return;
    const timer = window.setInterval(() => {
      const left = gateRequest.expires_at - Date.now();
      if (left <= 0) {
        stopPolling();
        setGateMode("expired");
      } else {
        setRemaining(left);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [gateMode, gateRequest, stopPolling]);

  async function startDiscordGate() {
    if (gateMode === "waiting" || gateMode === "claiming") return;
    setGateError(null);
    setError(null);
    try {
      const response = await fetch("/api/auth/request", { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as {
        token?: string;
        code?: string;
        expires_at?: number;
        error?: string;
      };
      if (!response.ok) {
        setGateError(data.error ?? "Could not start an authorization request");
        return;
      }
      const loginRequest: GateRequest = {
        token: String(data.token),
        code: String(data.code),
        expires_at: Number(data.expires_at),
      };
      setGateRequest(loginRequest);
      setRemaining(Math.max(0, loginRequest.expires_at - Date.now()));
      setGateMode("waiting");
      startPolling(loginRequest);
    } catch {
      setGateError("Network error — please try again");
    }
  }

  function resetGate() {
    stopPolling();
    setGateMode("form");
    setGateRequest(null);
    setGateError(null);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(data.error ?? "Login failed");
        setShake(true);
        window.setTimeout(() => setShake(false), 500);
        setLoading(false);
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error — please try again");
      setShake(true);
      window.setTimeout(() => setShake(false), 500);
      setLoading(false);
    }
  }

  const gateWaiting = gateMode === "waiting" || gateMode === "claiming";
  const countdown = `0:${String(Math.ceil(remaining / 1000)).padStart(2, "0")}`;

  return (
    <main className="flex min-h-screen flex-1 items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-[0_0_22px_var(--glow)]">
            <svg
              className="h-7 w-7"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <path d="M7 8h.01M7 12h.01M7 16h10" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Cruxx Studio</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Character Data Engine — administrator sign in
          </p>
        </div>

        {gateWaiting || gateMode === "denied" || gateMode === "expired" || gateMode === "used" ? (
          <Card className="glass-panel rounded-2xl border shadow-2xl">
            <Card.Content className="p-6 text-center">
              {gateWaiting && gateRequest && (
                <>
                  <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-border">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-border border-t-foreground" />
                  </div>
                  <h2 className="text-sm font-bold tracking-wide">
                    {gateMode === "claiming" ? "Claiming session…" : "Waiting for authorization"}
                  </h2>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    A request was posted to your Discord channel.
                    <br />
                    Click <span className="font-bold text-foreground">Authorize</span> there to sign in.
                  </p>
                  <p className="mt-3 font-mono text-xs text-muted-foreground">
                    code <span className="text-foreground">{gateRequest.code}</span>
                    {" · "}
                    {countdown}
                  </p>
                  <button
                    onClick={resetGate}
                    className="mt-4 text-xs text-muted-foreground underline-offset-2 transition hover:text-foreground hover:underline"
                  >
                    Cancel
                  </button>
                </>
              )}

              {gateMode === "denied" && (
                <p className="text-sm font-semibold text-foreground">
                  Request denied in Discord
                </p>
              )}
              {gateMode === "expired" && (
                <p className="text-sm font-semibold text-foreground">
                  Authorization expired
                </p>
              )}
              {gateMode === "used" && (
                <p className="text-sm font-semibold text-foreground">
                  Request already used
                </p>
              )}

              {(gateMode === "denied" || gateMode === "expired" || gateMode === "used") && (
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Nothing was signed in.
                </p>
              )}
              {gateError && (
                <p className="mt-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
                  {gateError}
                </p>
              )}
              {(gateMode === "denied" || gateMode === "expired" || gateMode === "used") && (
                <Button
                  onPress={resetGate}
                  variant="primary"
                  className="btn-neon mt-4 w-full px-4 py-2.5 text-sm font-semibold"
                >
                  Start again
                </Button>
              )}
            </Card.Content>
          </Card>
        ) : (
          <Card
            className={`glass-panel rounded-2xl border shadow-2xl ${
              shake ? "animate-[shake_0.4s_ease-in-out]" : ""
            }`}
          >
            <Card.Content className="p-6">
              <form onSubmit={handleSubmit}>
                <label className="block text-sm font-medium" htmlFor="username">
                  Username
                </label>
                <Input
                  id="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="mt-1.5"
                  placeholder="admin"
                  required
                />

                <label className="mt-4 block text-sm font-medium" htmlFor="password">
                  Password
                </label>
                <div className="relative mt-1.5">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-10"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition hover:text-foreground"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      {showPassword ? (
                        <>
                          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                          <circle cx="12" cy="12" r="3" />
                        </>
                      ) : (
                        <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24M10.73 5.08A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.16M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.39-1.61M2 2l20 20" />
                      )}
                    </svg>
                  </button>
                </div>

                {error && (
                  <p
                    role="alert"
                    className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                  >
                    {error}
                  </p>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  isDisabled={loading}
                  className="btn-neon mt-5 w-full px-4 py-2.5 text-sm font-semibold"
                >
                  {loading ? "Signing in…" : "Sign in"}
                </Button>
              </form>

              {/* Discord gate — webhook approval links */}
              <div className="mt-5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                or
                <span className="h-px flex-1 bg-border" />
              </div>

              {gateError && (
                <p className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {gateError}
                </p>
              )}

              <Button
                onPress={() => void startDiscordGate()}
                variant="outline"
                className="mt-4 w-full px-4 py-2.5 text-sm font-semibold"
              >
                <span className="inline-flex items-center justify-center gap-2">
                  Authorize via Discord
                </span>
              </Button>
              <p className="mt-2 text-center text-[11px] text-muted-foreground">
                Posts an approval request to your channel — press Authorize there to sign in.
              </p>
            </Card.Content>
          </Card>
        )}

        <p className="mt-4 text-center text-xs text-muted-foreground">
          Local credentials are the offline fallback when Discord is unavailable.
        </p>
      </div>
    </main>
  );
}
