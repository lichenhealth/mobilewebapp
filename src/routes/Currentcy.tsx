import CurrentcyCard from '../components/CurrentcyCard';
import AssistantDoor from '../components/AssistantDoor';
import MoneyInDoors from '../components/MoneyInDoors';
import ValueFlowCard from '../components/ValueFlowCard';
import BudgetCard from '../components/BudgetCard';
import SubscriptionsCard from '../components/SubscriptionsCard';
import CouponsCard from '../components/CouponsCard';
import RewardsCard from '../components/RewardsCard';
import TaxCard from '../components/TaxCard';
import CashOutCard from '../components/CashOutCard';
import MoneyPlaces from '../components/MoneyPlaces';
import Deliveries from '../components/Deliveries';
import MoneySafeguards from '../components/MoneySafeguards';
import './Concierge.css';
import './Mycelium.css';   // shares the myc__ centered-header vocabulary (Drive's shape)
import { useHashScroll } from '../lib/useHashScroll';

/** The wallet's own screen (founder 2026-09-13: "your wallet just lives in
 *  your profile… it should be a left nav on desktop and a bottom nav on
 *  mobile"). Profile's Current-cy drawer stays — several doors, one ledger.
 *  TopBar's arrow is the back button (no in-page second one). The brain is
 *  the MONEY COACH (founder 2026-09-13, same day): a Current-cy assistant
 *  like every section's — and like every section's, one switch turns it off.
 *  "Your Current-cy is like a checking account — you can earn it or you can
 *  load money into it" (founder 2026-10-01): the money-in doors are the
 *  shared MoneyInDoors component, which Profile's drawer mounts too. */
export default function Currentcy() {
  useHashScroll();
  return (
    <div className="cedit">
      {/* Drive's header grammar (founder 2026-10-02: "have the current-cy tab
          do the same, with the explanation of what it is in the middle…and
          with no gray line") — centered title + centered explanation via the
          same .myc__head classes Drive wears, no sticky bar, no hairline. */}
      <header className="myc__head">
        <h1 className="myc__title">Exchange</h1>
        {/* Founder 2026-10-02: "reflect that it is a bank account, a
            budgeting tool and a brokerage for the exchange of goods and
            services in a new economy." */}
        <p className="myc__sub">
          Where you hold your Current-cy, plan your budget, and settle what you
          give, trade and receive.
        </p>
      </header>
      {/* The old ?loaded=1 banner is GONE (founder 2026-10-02: "This is
          redundant, so let's get rid of the top bit") — the card's own green
          pending note carries a bank load, and /currentcy/how is the
          click-through that explains every speed. */}
      <div className="cedit__doors">
        <AssistantDoor section="currentcy" label="Your money coach — what moved, and where you could earn more" />
      </div>
      <MoneyInDoors />
      <CurrentcyCard />
      {/* MONEY OUT (founder 2026-10-29: "you can choose to have it be cash
          out, current-cy or either") — the wallet-level door covers earnings
          from anywhere: sessions, Marketplace, gifts. */}
      <MoneyPlaces />
      <CashOutCard />
      {/* Budget (founder 2026-10-02) — wallet page only for now; Profile's
          drawer stays the compact card, deliberately. */}
      <MoneySafeguards />
      <BudgetCard />
      <Deliveries />
      <SubscriptionsCard />
      <CouponsCard />
      <RewardsCard />
      <ValueFlowCard />
      <TaxCard />
    </div>
  );
}
