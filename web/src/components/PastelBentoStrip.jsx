import React from 'react';
import { motion } from 'framer-motion';
import { Database, ShieldAlert, Fingerprint, Terminal } from 'lucide-react';

const CARDS = [
  {
    title: 'Dual-Source Grounding',
    body: 'Cross-verifies CoinGecko Onchain DEX pools against raw Solana mainnet RPC account states.',
    icon: Database,
    lightBg: 'bg-[#efe6ff] text-[#1b132b]',
    darkBg: 'dark:bg-[#1e1730] dark:text-[#ede9fe] dark:border-white/[0.08]',
    iconBg: 'bg-white/80 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300',
  },
  {
    title: 'Token-2022 Backdoor Scan',
    body: 'Flags active mint/freeze authority, permanent delegates, transfer hooks, and hidden transfer taxes.',
    icon: ShieldAlert,
    lightBg: 'bg-[#e6f0ff] text-[#0f1d38]',
    darkBg: 'dark:bg-[#141f33] dark:text-[#e0edff] dark:border-white/[0.08]',
    iconBg: 'bg-white/80 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300',
  },
  {
    title: 'SHA-256 Evidence Digest',
    body: 'Canonicalizes every endpoint, JSONPath, slot, and verdict into a tamper-evident cryptographic hash.',
    icon: Fingerprint,
    lightBg: 'bg-[#ffefe0] text-[#2e1a0b]',
    darkBg: 'dark:bg-[#291c14] dark:text-[#ffedd5] dark:border-white/[0.08]',
    iconBg: 'bg-white/80 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300',
  },
  {
    title: 'Native MCP Agent Tools',
    body: 'Mount 4 zero-hallucination Solana tools directly into Claude Desktop, Cursor, or Antigravity.',
    icon: Terminal,
    lightBg: 'bg-[#ffe8ee] text-[#33101b]',
    darkBg: 'dark:bg-[#2b151e] dark:text-[#ffe4e6] dark:border-white/[0.08]',
    iconBg: 'bg-white/80 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
  },
];

export default function PastelBentoStrip() {
  return (
    <section className="mx-auto max-w-7xl px-4 pb-10 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {CARDS.map((card, idx) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.title}
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.38, delay: idx * 0.05 }}
              className={`rounded-[26px] border border-transparent p-6 ${card.lightBg} ${card.darkBg}`}
            >
              <div className={`mb-4 inline-flex h-10 w-10 items-center justify-center rounded-2xl ${card.iconBg}`}>
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="text-base font-extrabold tracking-tight">{card.title}</h3>
              <p className="mt-2 text-xs leading-relaxed opacity-80">{card.body}</p>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
}
