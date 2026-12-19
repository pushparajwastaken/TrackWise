"use client";
import { ReviewCard, type PendingImport } from "@/components/Import/ReviewCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/apiErrorMessage";
import API from "@/lib/axios";
import { MAX_SMS_MESSAGES, splitSms } from "@/lib/smsImport";
import type { SmsRejectReason } from "@/lib/smsParser";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

type Result =
  | { status: "added" }
  | { status: "duplicate" }
  | { status: "rejected"; reason: SmsRejectReason };

const REASONS: Record<SmsRejectReason, string> = {
  otp: "One-time password, so it was not saved.",
  promo: "Looks like an offer, not a transaction.",
  no_direction: "Doesn't say clearly that money was spent or received.",
  no_amount: "No amount found.",
  invalid_amount: "The amount couldn't be read.",
  too_long: "Too long to be one message. Leave a blank line between messages.",
  empty: "Nothing to read.",
};

export default function ImportPage() {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  /** Messages from the last paste that did not join the review list, and why. */
  const [skipped, setSkipped] = useState<{ message: string; why: string }[]>([]);
  const [items, setItems] = useState<PendingImport[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(
    () =>
      API.get("/api/imports")
        .then((res) => {
          setItems(res.data.pending ?? []);
          setLoadFailed(false);
        })
        .catch(() => setLoadFailed(true)),
    [],
  );

  useEffect(() => {
    load();
  }, [load]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const messages = splitSms(text);
    if (messages.length === 0) return;
    if (messages.length > MAX_SMS_MESSAGES) {
      toast("Too many messages", {
        description: `Paste up to ${MAX_SMS_MESSAGES} at a time. This is ${messages.length}.`,
      });
      return;
    }
    setSending(true);
    try {
      const res = await API.post("/api/imports", { messages });
      const results: Result[] = res.data.results;
      const added = results.filter((r) => r.status === "added").length;
      setSkipped(
        results.flatMap((r, i) =>
          r.status === "added"
            ? []
            : [
                {
                  message: messages[i],
                  why:
                    r.status === "duplicate"
                      ? "Already imported. If it's a separate payment, add it by hand."
                      : REASONS[r.reason],
                },
              ],
        ),
      );
      setText("");
      toast(added === 0 ? "Nothing new to review" : `${added} to review`);
      load();
    } catch (error) {
      toast("Couldn't read the messages", { description: getApiErrorMessage(error) });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="dashboard-container font-mono min-h-screen">
      <nav className="navbar-root">
        <div className="logo">TrackWise</div>
        <div className="links">
          <Link href="/dashboard" className="link-items">
            Dashboard
          </Link>
          <Link href="/expenses" className="link-items">
            Transactions
          </Link>
          <button className="btn" onClick={() => signOut({ callbackUrl: "/" })}>
            Sign Out
          </button>
        </div>
      </nav>

      <div className="mx-auto flex max-w-3xl flex-col gap-4 pb-10">
        <Card>
          <CardHeader>
            <CardTitle>Import from bank SMS</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={send} className="grid gap-3">
              <Label htmlFor="sms">Paste one or more messages</Label>
              <Textarea
                id="sms"
                aria-describedby="sms-hint"
                className="max-h-80 min-h-32"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Rs.250.00 debited from A/c XX1234 on 03-12-26 to ..."
              />
              <p id="sms-hint" className="text-xs text-muted-foreground">
                Leave a blank line between messages. Nothing counts towards your spending until you
                add it below, and a message&apos;s text is deleted once you add or ignore it.
              </p>
              <Button
                type="submit"
                className="justify-self-start"
                disabled={sending || text.trim() === ""}
                aria-busy={sending}
              >
                {sending ? "Reading…" : "Read messages"}
              </Button>
            </form>
            {skipped.length > 0 && (
              <div className="mt-4 grid gap-2" role="status">
                <p className="text-sm font-medium">Not added to the list</p>
                <ul className="grid gap-2">
                  {skipped.map(({ message, why }, i) => (
                    <li key={i} className="rounded-md border p-3 text-sm">
                      <span className="line-clamp-2 text-muted-foreground wrap-anywhere">
                        {message}
                      </span>
                      <span>{why}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <h2 className="text-base font-medium">To review{items && ` (${items.length})`}</h2>
        {loadFailed ? (
          <div className="flex items-center justify-between gap-2" role="alert">
            <p className="text-sm text-muted-foreground">Couldn&apos;t load your messages.</p>
            <Button variant="outline" onClick={load}>
              Try again
            </Button>
          </div>
        ) : !items ? (
          <Skeleton className="h-40 w-full" />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No messages waiting.</p>
        ) : (
          items.map((item) => <ReviewCard key={item.id} item={item} onDone={load} />)
        )}
      </div>
    </div>
  );
}
