"use client";

/** Printing is the only thing this page does, and it has to be a click. */
export default function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="p-btn">
      Print or save as PDF
    </button>
  );
}
