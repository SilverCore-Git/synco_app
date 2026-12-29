// pdfmake 0.3 ne publie pas ses types : juste ce que l'export PDF des documents utilise.
declare module 'pdfmake/build/pdfmake' {
    interface PdfDocument { getBlob(): Promise<Blob> }
    interface PdfMake {
        addVirtualFileSystem(vfs: Record<string, string>): void;
        setUrlAccessPolicy(policy: (url: string) => boolean): void;
        addFontContainer(container: unknown): void;
        addFonts(fonts: Record<string, Record<string, string>>): void;
        createPdf(definition: Record<string, unknown>): PdfDocument;
    }
    const pdfMake: PdfMake;
    export default pdfMake;
}
declare module 'pdfmake/build/vfs_fonts' {
    const vfs: Record<string, string>;
    export default vfs;
}
declare module 'pdfmake/build/standard-fonts/Courier' {
    const container: unknown;
    export default container;
}
