"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** The browser's own dialog: it traps focus and closes on Escape by itself. */
export function Modal(props: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      onClose={props.onClose}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl bg-paper p-6 text-ink"
    >
      <h2 id="modal-title" className="mb-4 text-lg font-semibold">
        {props.title}
      </h2>
      {props.children}
    </dialog>
  );
}
