"use client";
import { Button } from "@/components/ui/button";
import API from "@/lib/axios";
import { MessageSquareText } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

/** Link to the SMS import page, with how many messages are waiting for review. */
export const ImportLink = () => {
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    API.get("/api/imports")
      .then((res) => setWaiting(res.data.pending?.length ?? 0))
      .catch(() => {}); // The link is useful without its count.
  }, []);

  return (
    <Button asChild variant="outline" className="w-full">
      <Link href="/import">
        <MessageSquareText className="h-4 w-4" />
        Import from bank SMS
        {waiting > 0 && (
          <span className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">
            {waiting} to review
          </span>
        )}
      </Link>
    </Button>
  );
};
