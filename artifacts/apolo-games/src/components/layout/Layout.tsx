import React from "react";
import { Sidebar } from "./Sidebar";

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-background text-foreground font-sans">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        <div className="h-full flex flex-col">
          {children}
        </div>
      </main>
    </div>
  );
}
