// FIX — BaziChe UX fixes, 2026-12-07 (problem 5):
// The external "buy NURA/Diamonds" link (https://ashbringer.org, a Chinese
// crypto gift-card store) is removed. `NURA_PURCHASE_URL` is deleted here and
// its only use — the "Get NURA" anchor in shop.page.ts — must be deleted too.
// BEFORE applying: run `grep -rn NURA_PURCHASE_URL` in the repo; if any other
// file still imports it, remove that use first, or the build will break.

export interface ChainConfig
{
chainId: string;
name: string;
currency: { name: string; symbol: string; decimals: number };
rpcUrls: string[];
explorerUrls: string[];
site: string;
}

export const NURA_CHAIN: ChainConfig = {
chainId: '1020',
name: 'NuraChain',
currency: { name: 'Nura', symbol: 'NURA', decimals: 18 },
rpcUrls: ['https://rpc.nurachain.net'],
explorerUrls: ['https://explorer.nurachain.net'],
site: 'https://nurachain.net'
};

export function chainIsConfigured(chain: ChainConfig = NURA_CHAIN)
{
return /^0x[0-9a-fA-F]+$/.test(chain.chainId) && chain.rpcUrls.length > 0;
}
