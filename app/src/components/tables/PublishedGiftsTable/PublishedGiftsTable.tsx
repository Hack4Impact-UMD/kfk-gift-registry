import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { GiftStatus } from "common";
import { DataTable } from "../DataTable";
import { columns } from "./columns";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { downloadCsv, serializeCsv } from "@/lib/csv";
import { cn } from "@/lib/utils";
import { e164ToDisplay } from "@/components/ui/phone-input";
import { StatusSummaryHeader } from "./StatusSummaryHeader";
import {
  GiftStatusFilterChips,
  getVisibleGiftStatuses,
} from "./GiftStatusFilterChips";
import { StaffClaimDetailsDialog } from "./StaffClaimDetailsDialog";
import { AssignDonorDialog } from "./AssignDonorDialog";
import type {
  GiftClaimStatus,
  PublishedGiftsTableMeta,
  PublishedGiftsTableRow,
} from "./types";
import { useClaimGiftAsKFK } from "@/hooks/mutations/useStaffClaim";

interface PublishedGiftsTableProps {
  data: Array<PublishedGiftsTableRow>;
  className?: string;
  /** Filter by sponsor type (passed in from header cards) **/
  sponsorTypeFilter?: GiftClaimStatus | null;
  rowsPerPage?: number;
  paginated?: boolean;
}

export function PublishedGiftsTable({
  data,
  className = "",
  sponsorTypeFilter = null,
  rowsPerPage = 20,
  paginated = true,
}: PublishedGiftsTableProps) {
  const [globalSearch, setGlobalSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<GiftClaimStatus | null>(
    sponsorTypeFilter,
  );
  const [giftStatusFilter, setGiftStatusFilter] = useState<Array<GiftStatus>>(
    [],
  );
  const [selectedRow, setSelectedRow] = useState<PublishedGiftsTableRow | null>(
    null,
  );
  const [assignDonorRow, setAssignDonorRow] =
    useState<PublishedGiftsTableRow | null>(null);

  const claimMutation = useClaimGiftAsKFK();

  const tableMeta: PublishedGiftsTableMeta = {
    onClaimGift: (giftId) => claimMutation.mutate(giftId),
    onOpenClaimDetails: (row) => setSelectedRow(row),
    onOpenAssignDonor: (row) => setAssignDonorRow(row),
    claimingGiftId: claimMutation.isPending
      ? (claimMutation.variables ?? null)
      : null,
  };

  const filteredData = useMemo(() => {
    let result = data;

    if (activeFilter) {
      result = result.filter((row) => row.sponsorType === activeFilter);
    }

    if (giftStatusFilter.length > 0) {
      result = result.filter((row) =>
        giftStatusFilter.includes(row.giftStatus),
      );
    }

    return result;
  }, [activeFilter, giftStatusFilter, data]);

  const exportData = useMemo(() => {
    const normalizedSearch = globalSearch.trim().toLowerCase();
    if (!normalizedSearch) return filteredData;

    return filteredData.filter((row) =>
      [
        row.giftName,
        row.giftStatus,
        row.sponsorType,
        row.sponsorEmail,
        row.sponsorPhone,
        row.childName,
        row.parentName,
        row.parentEmail,
        row.parentPhone,
        row.dateClaimed,
        row.dateOfFulfillment,
        row.productUrl,
        row.privateNotes,
      ].some((value) =>
        String(value ?? "")
          .toLowerCase()
          .includes(normalizedSearch),
      ),
    );
  }, [filteredData, globalSearch]);

  const tableKey = `${activeFilter ?? "all"}-${giftStatusFilter.length > 0 ? giftStatusFilter.join(",") : "all"}`;

  const handleExport = () => {
    const csv = serializeCsv(exportData, [
      { header: "Gift Name", value: (row) => row.giftName },
      { header: "Price", value: (row) => row.listedPrice?.toFixed(2) },
      { header: "Gift Status", value: (row) => row.giftStatus },
      { header: "Sponsor Type", value: (row) => row.sponsorType },
      { header: "Donor Name", value: (row) => row.sponsorName?.trim() },
      { header: "Sponsor Email", value: (row) => row.sponsorEmail },
      {
        header: "Sponsor Phone",
        value: (row) => row.sponsorPhone && e164ToDisplay(row.sponsorPhone),
      },
      { header: "Child Name", value: (row) => row.childName },
      { header: "Parent Name", value: (row) => row.parentName },
      { header: "Parent Email", value: (row) => row.parentEmail },
      {
        header: "Parent Phone",
        value: (row) => row.parentPhone && e164ToDisplay(row.parentPhone),
      },
      { header: "Date Claimed", value: (row) => row.dateClaimed },
      {
        header: "Date of Fulfillment",
        value: (row) => row.dateOfFulfillment,
      },
      { header: "Product URL", value: (row) => row.productUrl },
      { header: "Notes", value: (row) => row.privateNotes },
    ]);

    downloadCsv("published-gifts.csv", csv);
  };

  return (
    <div className={cn("flex flex-col gap-6", className)}>
      {/* Status Summary Cards */}
      <StatusSummaryHeader
        data={data}
        activeFilter={activeFilter}
        onFilterChange={(filter) => {
          setActiveFilter(filter);
          const visible = getVisibleGiftStatuses(filter);
          if (!visible) {
            setGiftStatusFilter([]);
          } else {
            setGiftStatusFilter((prev) =>
              prev.filter((status) => visible.includes(status)),
            );
          }
        }}
      />

      <div className="flex flex-col gap-4 pt-6">
        {/* Search, Gift Status Filter, and Export */}
        <div className="rounded-md border bg-card px-4 py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex w-full items-center sm:mr-auto sm:w-56">
              <Search className="absolute left-2 h-4 w-4 text-gray-500 pointer-events-none" />
              <Input
                placeholder="Search"
                aria-label="Search gifts"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                className="pl-8 border-gray-300 text-gray-700 focus-visible:ring-1"
              />
            </div>
            <Button
              onClick={handleExport}
              className="sm:ml-auto flex items-center gap-2 bg-kfk-blue text-white hover:bg-kfk-blue/90"
            >
              Export
            </Button>
          </div>
          {activeFilter !== "unclaimed" && (
            <div className="mt-3 border-t pt-3">
              <GiftStatusFilterChips
                activeFilters={giftStatusFilter}
                claimFilter={activeFilter}
                onFilterChange={setGiftStatusFilter}
              />
            </div>
          )}
        </div>

        {/* Data Table */}
        <DataTable
          key={tableKey}
          columns={columns}
          data={filteredData}
          options={{ meta: tableMeta }}
          globalSearch={globalSearch}
          onGlobalSearchChange={setGlobalSearch}
          rowsPerPage={rowsPerPage}
          paginated={paginated}
        />

        {selectedRow && (
          <StaffClaimDetailsDialog
            key={selectedRow.id}
            giftId={selectedRow.id}
            giftName={selectedRow.giftName}
            open={!!selectedRow}
            onOpenChange={(open) => {
              if (!open) setSelectedRow(null);
            }}
          />
        )}

        {assignDonorRow && (
          <AssignDonorDialog
            key={assignDonorRow.id}
            row={assignDonorRow}
            open={!!assignDonorRow}
            onOpenChange={(open) => {
              if (!open) setAssignDonorRow(null);
            }}
          />
        )}
      </div>
    </div>
  );
}
