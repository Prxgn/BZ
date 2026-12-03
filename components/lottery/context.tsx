"use client";

import { createContext, useContext } from "react";
import type { LotteryData } from "@/lib/lottery/types";
import type { useLotteryStore } from "@/lib/lottery/store";

type Store = Omit<ReturnType<typeof useLotteryStore>, "data">;

export interface LotteryCtxValue {
  data: LotteryData;
  actions: Store;
  /** The signed-in account's role. Setting the manager PIN is the owner's. */
  role: "OWNER" | "CLERK";
  selectedDate: string;
  setSelectedDate: (d: string) => void;
  showToast: (msg: string) => void;
  confirm: (title: string, message: string, onConfirm: () => void) => void;
  openBookActions: (bookNumber: string) => void;
  openReceive: () => void;
  openActivate: () => void;
  openReturn: () => void;
}

export const LotteryCtx = createContext<LotteryCtxValue | null>(null);

export function useLottery(): LotteryCtxValue {
  const ctx = useContext(LotteryCtx);
  if (!ctx) throw new Error("useLottery must be used inside LotteryApp");
  return ctx;
}
