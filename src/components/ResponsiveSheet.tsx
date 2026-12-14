"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { SPRING_SNAPPY } from "./motion/MotionPrimitives";

interface ResponsiveSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: ReactNode;
}

export function ResponsiveSheet({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = "md:max-w-lg",
  children,
}: ResponsiveSheetProps) {
  const [desktop, setDesktop] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches,
  );
  const reduce = useReducedMotion();
  const previousFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const sync = () => setDesktop(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const hidden = reduce ? { opacity: 0 } : desktop ? { x: "100%" } : { y: "100%" };
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <AnimatePresence>
        {open && (
          <Dialog.Portal key="sheet" forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-[1100] bg-slate-950/35"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduce ? 0 : 0.18 }}
              />
            </Dialog.Overlay>
            <Dialog.Content
              asChild
              forceMount
              onOpenAutoFocus={() => {
                previousFocus.current = document.activeElement as HTMLElement;
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                previousFocus.current?.focus({ preventScroll: true });
              }}
              {...(!subtitle && { "aria-describedby": undefined })}
            >
              <motion.div
                className={"uw-sheet " + maxWidthClass}
                initial={hidden}
                animate={{ x: 0, y: 0, opacity: 1 }}
                exit={hidden}
                transition={reduce ? { duration: 0 } : SPRING_SNAPPY}
              >
                <span className="mx-auto mt-2 h-1 w-10 rounded-full bg-slate-300 md:hidden" />
                <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
                  <div className="min-w-0">
                    <Dialog.Title className="text-lg font-semibold tracking-tight">
                      {title}
                    </Dialog.Title>
                    {subtitle && (
                      <Dialog.Description className="mt-1 break-words text-sm text-muted-foreground">
                        {subtitle}
                      </Dialog.Description>
                    )}
                  </div>
                  <Dialog.Close aria-label="Đóng" className="uw-icon">
                    <X size={20} />
                  </Dialog.Close>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
                  {children}
                </div>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
