// WhatsApp support: the Me screen shows a "Chat with support" button that
// opens wa.me with this number. Needs on Render: WHATSAPP_SUPPORT_NUMBER
// (digits only, e.g. 2348012345678). Unset = no button.
//
// The app sends no WhatsApp messages itself (the unused Cloud API sender was
// removed in v2.60.0), so WHATSAPP_TOKEN and WHATSAPP_PHONE_ID are not needed.

export function supportNumber(): string {
  return (process.env.WHATSAPP_SUPPORT_NUMBER || "").replace(/\D/g, "");
}

// Public config for the app (support button): the number only.
export function whatsappPublic(): { supported: boolean; supportNumber: string } {
  const n = supportNumber();
  return { supported: Boolean(n), supportNumber: n };
}
