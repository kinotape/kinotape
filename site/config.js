/* =========================================================
   KINOTAPE — the ONE file with token + link data. Every page reads window.KINOTAPE
   and re-reads this file every ~15 s, so a new CA or link shows up without a reload.
   Empty ('') = "CA coming soon" in the home hero / COMING SOON dialog for links.
   launch.py edits this file at launch. Only TRUE data. No roadmap, no launch time.
   ========================================================= */
window.KINOTAPE = {
  name: 'Kinotape',
  ticker: 'KINO',
  website: 'https://kinotape.xyz',
  redirectToDomain: true,   // kinotape.xyz serves (14 Dec 2026): *.pages.dev visitors go to kinotape.xyz
  chain: 'Robinhood Chain',
  chainId: 4663,
  launchpad: 'Pons',

  // Contract address (CA): written by launch.py AFTER the token exists. Shown ONLY in the home hero.
  contractAddress: '',

  // No launch time is ever shown: before the CA exists the hero box simply says "CA coming soon".
  launchAt: '',
  launchAtFrom: '',
  caWatchFrom: '',   // optional ISO time (UTC): from here for 90 min, pages re-check this file every 3 s until the CA is set

  supply: '0',

  // Disclosure (binding project rule): EVERY wallet owned by the dev or team, including launch whitelist wallets.
  // Shown on /token. launch.py refuses to publish a CA while this list is empty.
  //   { address: '0x…', role: 'Creator' | 'Whitelist' | 'Team', rule: 'when it may sell, in plain words' }
  devWallets: [],
  keepOnlineDays: 30,   // site, X and Telegram stay up at least this long after launch

  // Holder pass (balance of $KINO on Robinhood Chain, read on-chain at the moment of use)
  holderMin: 1000000,  // Holder
  proMin: 5000000,     // Pro

  // Burn pass: burn this much $KINO from a wallet linked to your account (a plain transfer to 0x…dEaD), claim the tx in the app,
  // and the engine verifies it on Robinhood Chain and gives that account the tier for 24 hours. Nothing is sent to the team.
  // The engine reads these two numbers from this file (like holderMin/proMin).
  passHolderBurn: 100000,  // 24 h Holder pass
  passProBurn: 500000,     // 24 h Pro pass

  // Burns: tokens a dev wallet sent to the dead/zero address, each one listed on /token with its transaction. None promised.
  burn: '0x000000000000000000000000000000000000dEaD',
  burns: [],

  links: {
    x: 'https://x.com/Kinotapexyz',
    telegram: 'https://t.me/kinotapexyz',
    github: 'https://github.com/kinotape/kinotape',
    pons: '',       // empty = automatic: https://ponsfamily.com/launchpad/<CA>
  },

  // Robinhood Chain (public). publicnode first: the official host is DNS-blocked by some ISPs.
  rpc: ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org', 'https://robinhood.daybreak-rpc.network', 'https://rpc.mainnet.chain.robinhood.com'],
  explorer: 'https://robinhoodchain.blockscout.com',
};
