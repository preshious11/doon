// A generated close text is shown only after a person has approved it. Until then the app shows its plain sentence.
export function visibleCloseText(text: string | null | undefined, status: string | null | undefined): string | undefined {
  if (status !== 'approved') return undefined;
  return text ? text : undefined;
}
