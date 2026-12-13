import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { UserRole } from "common";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useAllUserProfiles } from "@/hooks/queries/useAllUserProfiles";
import { useAdminAssignGiftDonor } from "@/hooks/mutations/useStaffClaim";
import { cn } from "@/lib/utils";
import type { PublishedGiftsTableRow } from "./types";

type AssignDonorDialogProps = {
  row: PublishedGiftsTableRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function describeCurrentSponsor(row: PublishedGiftsTableRow) {
  switch (row.sponsorType) {
    case "unclaimed":
      return "This gift is unclaimed. Assigning a donor marks it as claimed.";
    case "claimed_kfk":
      return "This gift is claimed by KFK. Assigning a donor replaces the KFK claim.";
    case "claimed_donor":
      return `This gift is claimed by ${row.sponsorName?.trim() || "a donor"}. Assigning a donor replaces their claim.`;
  }
}

/**
 * Lets staff make any existing donor account the sponsor of a gift, whatever
 * its current claim. Purchase/delivery progress carries over to the new donor.
 */
export function AssignDonorDialog({
  row,
  open,
  onOpenChange,
}: AssignDonorDialogProps) {
  const [search, setSearch] = useState("");
  const [selectedDonorId, setSelectedDonorId] = useState<string | null>(null);

  const usersQuery = useAllUserProfiles();
  const assignMutation = useAdminAssignGiftDonor();

  const donors = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return (usersQuery.data ?? [])
      .filter((user) => user.role === UserRole.DONOR && user.enabled)
      .filter(
        (user) =>
          !normalizedSearch ||
          user.name.toLowerCase().includes(normalizedSearch) ||
          user.email.toLowerCase().includes(normalizedSearch),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [usersQuery.data, search]);

  const handleAssign = () => {
    if (!selectedDonorId) return;
    assignMutation.mutate(
      { giftId: row.id, donorId: selectedDonorId },
      { onSuccess: () => onOpenChange(false) },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Flex column so only the donor list scrolls; search and actions stay put. */}
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign Donor</DialogTitle>
          <DialogDescription>{row.giftName}</DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">
          {describeCurrentSponsor(row)}
        </p>

        <div className="relative flex items-center">
          <Search className="absolute left-2 h-4 w-4 text-gray-500 pointer-events-none" />
          <Input
            placeholder="Search by name or email"
            aria-label="Search donors"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8"
          />
        </div>

        {usersQuery.isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Spinner className="size-6" />
          </div>
        ) : usersQuery.error ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <p className="text-sm text-destructive">Failed to load donors.</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => usersQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : donors.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No donors found.
          </p>
        ) : (
          <ul
            role="listbox"
            aria-label="Donors"
            className="max-h-72 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-md border divide-y"
          >
            {donors.map((donor) => {
              const selected = donor.id === selectedDonorId;
              const isCurrent =
                row.sponsorType === "claimed_donor" &&
                donor.email === row.sponsorEmail;
              return (
                <li
                  key={donor.id}
                  role="option"
                  aria-selected={selected}
                  tabIndex={0}
                  onClick={() => setSelectedDonorId(donor.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedDonorId(donor.id);
                    }
                  }}
                  className={cn(
                    "cursor-pointer px-3 py-2 text-sm outline-none hover:bg-muted focus-visible:bg-muted",
                    selected && "bg-kfk-blue/10 hover:bg-kfk-blue/10",
                  )}
                >
                  <p className="font-medium text-foreground">
                    {donor.name}
                    {isCurrent && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        (current)
                      </span>
                    )}
                  </p>
                  <p className="text-muted-foreground">{donor.email}</p>
                </li>
              );
            })}
          </ul>
        )}

        {assignMutation.error && (
          <p className="text-sm text-destructive">
            {assignMutation.error.message}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!selectedDonorId || assignMutation.isPending}
            onClick={handleAssign}
          >
            {assignMutation.isPending ? <Spinner /> : "Assign"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
