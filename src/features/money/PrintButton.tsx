'use client';
/** Prints the page, or saves it as a PDF: the menus stay off the paper (@media print in ajar.css). */
export const PrintButton = () => <p className="noprint"><button type="button" className="btn btn--ghost ghost" onClick={() => window.print()}>Print or save as PDF</button></p>;
