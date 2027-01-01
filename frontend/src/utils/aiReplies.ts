export interface PriceCheck { amount: string; from: string[] }
export interface AiDraft {
  id: string; reply: string; needsHuman: boolean; humanReason: string; interest: string; interestReason: string; stillToAsk: string[]; prices: PriceCheck[];
}
export interface AiChatRow { id: string; customerName: string; phone: string; leadId: string | null; ownerId: string; ownerName: string; updatedAt: string; lastMessage?: string | null }
export interface AiChat extends AiChatRow { messages: Array<{ id: string; sender: 'customer' | 'staff'; body: string; createdAt: string }>; draft: AiDraft | null }
export interface Knowledge {
  id: string; title: string; category: string; details: string; source: string; checkedBy: string; checkedOn: string; expiresOn: string | null; expired: boolean;
}
export interface AiSettings { enabled: boolean; model: string; monthlyLimit: number; connected: boolean; usage: { cost: number; drafts: number }; models: Array<{ id: string; name: string }> }

export const KNOWLEDGE_KINDS: Record<string, string> = { package: 'Package', price: 'Price', policy: 'Policy', question: 'Common question', other: 'Other' };
export const INTEREST: Record<string, string> = { hot: 'Hot', warm: 'Warm', cold: 'Cold', unknown: 'Not clear yet' };

/** "45000" becomes "Rs 45,000". A discount stays "10%". */
export const showAmount = (amount: string) =>
  amount === 'words' ? 'A price in words' : amount.endsWith('%') ? amount : `Rs ${Number(amount).toLocaleString('en-US')}`;
export const uncheckedPrices = (draft: AiDraft | null) => (draft?.prices || []).filter((price) => !price.from.length);
export const chatName = (chat: { customerName: string; phone: string }) => chat.customerName || chat.phone;
