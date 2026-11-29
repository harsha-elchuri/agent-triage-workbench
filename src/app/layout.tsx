import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Agent Triage Workbench — Regulated Enterprise AI Reference App",
  description:
    "Live support-ticket triage agent with MCP tool traces, 30-case golden eval harness, multi-model cost routing, and HIPAA/PCI guardrails. Built by Harsha Elchuri.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
