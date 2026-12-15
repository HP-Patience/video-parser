declare module 'foliate-js/view.js' {
  export function makeBook(file: File): Promise<{
    toc?: import('./readers').Chapter[];
    sections: { id: string }[];
    transformTarget: EventTarget;
    getCover(): Promise<Blob | null>;
    metadata: Record<string, unknown>;
    destroy(): void;
  }>;
}
