// WebKit may deliver the confirming Enter just after compositionend with
// isComposing already false. Key code 229 still belongs to the input method.
export const composing = (event: KeyboardEvent) =>
  event.isComposing || event.keyCode === 229;
