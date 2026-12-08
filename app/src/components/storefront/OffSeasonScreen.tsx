import heroScene from "@/assets/off-season/offseason-hero-scene.svg";
import childrenReceivedBackground from "@/assets/off-season/stats-children-received.svg";
import donationAmountBackground from "@/assets/off-season/stats-donation-amount.svg";
import giftsPurchasedBackground from "@/assets/off-season/stats-gifts-purchased.svg";
import peopleDonatedBackground from "@/assets/off-season/stats-people-donated.svg";
import { useAllGiftDrives } from "@/hooks/queries/useAllGiftDrives";
import { useOffSeasonStats } from "@/hooks/queries/useOffSeasonStats";
import {
  formatISODate,
  getLatestCompletedDrive,
  getNextScheduledDrive,
} from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";
import { useMemo } from "react";
import type { ReactNode } from "react";
import { DateTime } from "luxon";
import { GiftDriveStats } from "@/components/storefront/GiftDriveStats";
import { ArrowDown } from "lucide-react";
import type { GiftDrive } from "common";
import type {
  OffSeasonStats,
  StorefrontStats,
} from "@/server/functions/storefront";

type StatCardProps = {
  backgroundSrc: string;
  value: string;
  label: string;
  className?: string;
  contentClassName?: string;
};

function StatCard({
  backgroundSrc,
  value,
  label,
  className,
  contentClassName,
}: StatCardProps) {
  return (
    <div className={className}>
      <div className="relative isolate overflow-hidden rounded-xl">
        <img
          src={backgroundSrc}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div
          className={`relative z-10 flex min-h-28 flex-col justify-center gap-1 px-6 py-5 font-gaegu text-black sm:min-h-32 sm:px-8 ${contentClassName ?? ""}`}
        >
          <p className="text-2xl leading-tight font-bold sm:text-3xl">
            {value}
          </p>
          <p className="text-lg leading-tight sm:text-2xl">{label}</p>
        </div>
      </div>
    </div>
  );
}

type OffSeasonScreenProps = {
  noChildrenYet?: boolean;
};

export function OffSeasonScreen({ noChildrenYet }: OffSeasonScreenProps) {
  const {
    data: drives,
    isPending: isDrivesPending,
    isError: isDrivesError,
  } = useAllGiftDrives();

  const latestCompletedDrive = useMemo(
    () => (drives ? getLatestCompletedDrive(drives) : undefined),
    [drives],
  );
  const nextScheduledDrive = useMemo(
    () => (drives ? getNextScheduledDrive(drives) : undefined),
    [drives],
  );

  const { data: recentDriveStats, isError: isRecentDriveStatsError } =
    useOffSeasonStats(latestCompletedDrive?.id);

  if (isDrivesPending) {
    return (
      <div className="flex min-h-96 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (isDrivesError) {
    return (
      <div className="flex min-h-96 items-center justify-center px-4 text-center">
        <p className="font-gaegu text-xl text-kfk-red">
          Error loading gift drive information. Please try again later.
        </p>
      </div>
    );
  }

  const sessionCopy = noChildrenYet
    ? "Our gift drive is in session, but children profiles aren't available just yet. Check back soon!"
    : nextScheduledDrive
      ? `The gift drive is currently not in session, but our next one begins ${formatISODate(nextScheduledDrive.startDate)} for the ${nextScheduledDrive.cycle} drive.`
      : "The gift drive is currently not in session. Check back soon for our next annual drive.";
  const introCopy = `Thank you for being part of our annual gift drive. ${sessionCopy}`;

  return (
    <DriveSummaryScreen
      introCopy={introCopy}
      statsDrive={isRecentDriveStatsError ? undefined : latestCompletedDrive}
      stats={recentDriveStats}
    />
  );
}

// The first year of the gift drive, for the "N years strong" count.
const FIRST_GIFT_DRIVE_YEAR = 2008;

type DriveFulfilledScreenProps = {
  drive: GiftDrive;
  stats: StorefrontStats;
};

/**
 * Shown while a drive is in session but every child's gifts are claimed.
 * Counts claimed gifts, since donors may not have marked purchases yet.
 */
export function DriveFulfilledScreen({
  drive,
  stats,
}: DriveFulfilledScreenProps) {
  const years = DateTime.fromISO(drive.startDate).year - FIRST_GIFT_DRIVE_YEAR;

  return (
    <>
      <GiftDriveStats
        drive={drive}
        stats={stats}
        statsPending={false}
        heading="Every Child Has Been Fulfilled!"
      />
      <DriveSummaryScreen
        action={
          drive.donationUrl ? (
            <p className="mt-6 max-w-md text-sm leading-6 text-black sm:text-base">
              If you would like another way to help our families this holiday
              season, please make a tax deductible donation through our gift
              donate link{" "}
              <a
                href={drive.donationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-kfk-blue underline hover:text-kfk-blue/80"
              >
                here
              </a>
              .
            </p>
          ) : undefined
        }
        introCopy={`Thanks to many generous supporters, we have reached 100% fulfillment ${years} years strong! ${stats.childrenWithGifts.toLocaleString("en-US")} children are currently receiving ${stats.giftsClaimed.toLocaleString("en-US")} gifts due to the kindness, love, care and compassion of many amazing donors!`}
        statsDrive={drive}
        stats={{
          totalPurchasedGifts: stats.giftsClaimed,
          childrenReceivedGifts: stats.childrenWithGifts,
          donationAmount: stats.donationAmountClaimed,
          uniqueDonors: stats.uniqueDonors,
        }}
      />
    </>
  );
}

type DriveSummaryScreenProps = {
  introCopy: string;
  /** Rendered below the intro copy, e.g. a call to action. */
  action?: ReactNode;
  /** The drive whose stats are shown; leave undefined to hide the stats. */
  statsDrive: GiftDrive | undefined;
  /** Undefined while the stats are loading. */
  stats: OffSeasonStats | undefined;
};

function DriveSummaryScreen({
  introCopy,
  action,
  statsDrive,
  stats,
}: DriveSummaryScreenProps) {
  const showStats = !!statsDrive;

  return (
    <div className="bg-white">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10 lg:gap-10 lg:py-12">
        <section className="rounded-4xl bg-gradient-to-br from-white via-kfk-yellow/10 to-kfk-yellow/20 px-5 py-8 shadow-sm ring-1 ring-black/5 sm:px-8 lg:px-10">
          <div className="grid items-center gap-8 lg:grid-cols-2">
            <div className="order-2 lg:order-1">
              <div
                aria-hidden="true"
                className="pointer-events-none mx-auto min-h-80 w-full max-w-xl select-none bg-contain bg-center bg-no-repeat lg:min-h-96 lg:max-w-none"
                style={{ backgroundImage: `url(${heroScene})` }}
              />
            </div>

            <div className="order-1 flex flex-col items-center text-center lg:order-2 lg:items-start lg:text-left">
              <h1 className="font-gaegu text-4xl leading-none text-black sm:text-5xl">
                Hey there!
              </h1>
              <p className="mt-5 max-w-md text-sm leading-6 text-black sm:text-base">
                {introCopy}
              </p>
              {action}
              {showStats ? (
                <>
                  <p className="mt-6 max-w-sm font-gaegu text-xl leading-7 text-black sm:text-2xl">
                    Before you go, check out our most recent gift drive stats
                    below.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      document
                        .getElementById("recent-drive-stats")
                        ?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        });
                    }}
                    className="mt-5 inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-black text-black transition-colors hover:bg-black hover:text-white"
                    aria-label="Jump to recent drive stats"
                  >
                    <ArrowDown className="h-5 w-5" />
                  </button>
                </>
              ) : null}
            </div>
          </div>
        </section>

        {showStats ? (
          <section
            id="recent-drive-stats"
            className="space-y-6 border-t-4 border-dashed border-black pt-8"
          >
            <div className="text-center">
              <h2 className="font-gaegu text-3xl leading-tight text-black sm:text-4xl">
                {statsDrive.cycle} Gift Drive Stats
              </h2>
            </div>

            {!stats ? (
              <div className="flex min-h-52 items-center justify-center rounded-3xl bg-kfk-yellow/10">
                <Spinner />
              </div>
            ) : (
              <div className="grid gap-4">
                <StatCard
                  backgroundSrc={giftsPurchasedBackground}
                  value={stats.totalPurchasedGifts.toLocaleString("en-US")}
                  label="Gifts Purchased"
                />
                <StatCard
                  backgroundSrc={childrenReceivedBackground}
                  value={stats.childrenReceivedGifts.toLocaleString("en-US")}
                  label="Children Received Gifts"
                  contentClassName="items-start text-left md:items-end md:text-right"
                />
                <div className="grid gap-4 md:grid-cols-2">
                  <StatCard
                    backgroundSrc={donationAmountBackground}
                    value={new Intl.NumberFormat("en-US", {
                      style: "currency",
                      currency: "USD",
                      maximumFractionDigits: 0,
                    }).format(stats.donationAmount)}
                    label="Donation Amount"
                  />
                  <StatCard
                    backgroundSrc={peopleDonatedBackground}
                    value={stats.uniqueDonors.toLocaleString("en-US")}
                    label="People Donated"
                    contentClassName="items-center text-center"
                  />
                </div>
              </div>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
