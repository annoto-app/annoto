import { create } from 'zustand';

/** What the last one-note export did, shown once at the bottom of the window. */
export interface ExportNoticeValue {
  tone: 'done' | 'error';
  text: string;
  /** The exported file, relative to its folder: "Show" reveals it. */
  reveal?: string;
}

interface ExportNoticeState {
  notice: ExportNoticeValue | null;
}

export const useExportNotice = create<ExportNoticeState>(() => ({ notice: null }));

export const showExportNotice = (notice: ExportNoticeValue | null): void => useExportNotice.setState({ notice });
