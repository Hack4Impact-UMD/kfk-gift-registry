import { useState } from "react";
import type { CSSProperties } from "react";
import { format } from "date-fns";
import { DateTime } from "luxon";
import { GiftDriveSchema } from "common";
import type { GiftDrive } from "common";
import { DayPicker } from "react-day-picker";
import type { DateRange } from "react-day-picker";
import { CalendarIcon } from "@/components/icons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCreateGiftDrive } from "@/hooks/mutations/useCreateGiftDrive";
import { useUpdateGiftDrive } from "@/hooks/mutations/useUpdateGiftDrive";
import { cn } from "@/lib/utils";

interface GiftDriveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  initial?: GiftDrive;
}

interface FormState {
  cycle: string;
  dateRange: DateRange | undefined;
  isTestDrive: boolean;
  donationUrl: string;
}

type DayPickerStyle = CSSProperties & Record<`--rdp-${string}`, string>;

function toPickerDate(iso: string | undefined): Date | undefined {
  if (!iso) return undefined;
  const dateTime = DateTime.fromISO(iso);
  return dateTime.isValid
    ? dateTime.toLocal().startOf("day").toJSDate()
    : undefined;
}

function toUtcIso(
  date: Date | undefined,
  boundary: "start" | "end",
): string | null {
  if (!date) return null;
  const dateTime = DateTime.fromJSDate(date, { zone: "local" });
  const normalized =
    boundary === "start" ? dateTime.startOf("day") : dateTime.endOf("day");

  return normalized.isValid ? normalized.toUTC().toISO() : null;
}

function isSameLocalDay(date: Date, iso: string) {
  const selected = DateTime.fromJSDate(date, { zone: "local" });
  const existing = DateTime.fromISO(iso);

  if (!selected.isValid || !existing.isValid) {
    return false;
  }

  return selected.hasSame(existing.toLocal(), "day");
}

function formatDateRange(dateRange: DateRange | undefined) {
  if (!dateRange?.from) {
    return "Pick a date range";
  }

  if (
    dateRange.to &&
    dateRange.from.toDateString() === dateRange.to.toDateString()
  ) {
    return format(dateRange.from, "LLL d, y");
  }

  if (!dateRange.to) {
    return format(dateRange.from, "LLL d, y");
  }

  return `${format(dateRange.from, "LLL d, y")} - ${format(
    dateRange.to,
    "LLL d, y",
  )}`;
}

function toUtcDateRange(dateRange: DateRange | undefined) {
  if (!dateRange?.from || !dateRange?.to) {
    return { startDate: null, endDate: null };
  }

  return {
    startDate: toUtcIso(dateRange.from, "start"),
    endDate: toUtcIso(dateRange.to, "end"),
  };
}

function normalizeDateRange(dateRange: DateRange | undefined) {
  if (!dateRange?.from || dateRange.to) {
    return dateRange;
  }

  return {
    from: dateRange.from,
    to: dateRange.from,
  };
}

function getEndDateForSave(
  endDate: Date | undefined,
  originalEndDate?: string | null,
) {
  if (!endDate) return null;
  if (originalEndDate && isSameLocalDay(endDate, originalEndDate)) {
    return originalEndDate;
  }
  return toUtcIso(endDate, "end");
}

function initialState(mode: "create" | "edit", initial?: GiftDrive): FormState {
  if (mode === "edit" && initial) {
    const from = toPickerDate(initial.startDate);
    const to = toPickerDate(initial.endDate);

    return {
      cycle: initial.cycle,
      dateRange: from && to ? { from, to } : undefined,
      isTestDrive: initial.isTestDrive ?? false,
      donationUrl: initial.donationUrl ?? "",
    };
  }

  return {
    cycle: "",
    dateRange: undefined,
    isTestDrive: false,
    donationUrl: "",
  };
}

export function GiftDriveDialog({
  open,
  onOpenChange,
  mode,
  initial,
}: GiftDriveDialogProps) {
  const isMobile = useIsMobile();
  const { mutateAsync: createDrive, isPending: isCreating } =
    useCreateGiftDrive();
  const { mutateAsync: updateDrive, isPending: isUpdating } =
    useUpdateGiftDrive();
  const [form, setForm] = useState<FormState>(() =>
    initialState(mode, initial),
  );
  const [error, setError] = useState<string | null>(null);

  const isPending = isCreating || isUpdating;

  const calendarStyle: DayPickerStyle = {
    "--rdp-day-width": "32px",
    "--rdp-day-height": "32px",
    "--rdp-day_button-width": "30px",
    "--rdp-day_button-height": "30px",
    "--rdp-months-gap": "0.75rem",
    "--rdp-nav_button-width": "1.75rem",
    "--rdp-nav_button-height": "1.75rem",
    "--rdp-nav-height": "2rem",
    "--rdp-weekday-padding": "0.2rem 0",
  };

  async function handleSave() {
    const cycle = form.cycle.trim();
    const { startDate } = toUtcDateRange(form.dateRange);
    const endDate = getEndDateForSave(
      form.dateRange?.to,
      mode === "edit" ? initial?.endDate : undefined,
    );

    if (!cycle) {
      setError("Enter a cycle name.");
      return;
    }

    if (!startDate || !endDate) {
      setError("Select a start and end date.");
      return;
    }

    if (DateTime.fromISO(endDate) <= DateTime.fromISO(startDate)) {
      setError("End date must be after start date.");
      return;
    }

    const donationUrl = GiftDriveSchema.shape.donationUrl.safeParse(
      form.donationUrl.trim(),
    );
    if (!donationUrl.success) {
      setError(donationUrl.error.issues[0].message);
      return;
    }

    setError(null);

    const fields = {
      cycle,
      startDate,
      endDate,
      isTestDrive: form.isTestDrive,
      donationUrl: donationUrl.data,
    };
    if (mode === "create") {
      await createDrive(fields);
    } else if (initial) {
      await updateDrive({ id: initial.id, ...fields });
    }

    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "New gift drive" : "Edit gift drive"}
          </DialogTitle>
          <DialogDescription>
            {mode === "create"
              ? "Create a new drive for staff, forms, and storefront activity."
              : "Update the cycle and date window for this drive."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="gift-drive-cycle">Cycle</Label>
            <Input
              id="gift-drive-cycle"
              placeholder="Winter 2026"
              value={form.cycle}
              onChange={(e) => {
                setForm((current) => ({ ...current, cycle: e.target.value }));
                if (error) setError(null);
              }}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Drive dates</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className={cn(
                    "w-full justify-start text-left font-normal",
                    !form.dateRange?.from && "text-muted-foreground",
                  )}
                >
                  <CalendarIcon className="size-4 shrink-0" />
                  {formatDateRange(form.dateRange)}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-2" align="start">
                <DayPicker
                  mode="range"
                  selected={form.dateRange}
                  numberOfMonths={isMobile ? 1 : 2}
                  style={calendarStyle}
                  defaultMonth={form.dateRange?.from}
                  onSelect={(dateRange) => {
                    setForm((current) => ({
                      ...current,
                      dateRange: normalizeDateRange(dateRange),
                    }));
                    if (error) setError(null);
                  }}
                />
              </PopoverContent>
            </Popover>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="gift-drive-donation-url">
              Donation link (optional)
            </Label>
            <Input
              id="gift-drive-donation-url"
              type="url"
              placeholder="https://givebutter.com/..."
              value={form.donationUrl}
              onChange={(e) => {
                setForm((current) => ({
                  ...current,
                  donationUrl: e.target.value,
                }));
                if (error) setError(null);
              }}
            />
            <p className="text-xs text-muted-foreground">
              Shown on the storefront once every child has been sponsored.
            </p>
          </div>

          <div className="flex items-start gap-2">
            <Checkbox
              id="gift-drive-test"
              className="mt-0.5"
              checked={form.isTestDrive}
              onCheckedChange={(checked) =>
                setForm((current) => ({
                  ...current,
                  isTestDrive: checked === true,
                }))
              }
            />
            <div className="space-y-0.5">
              <Label htmlFor="gift-drive-test">Test drive</Label>
              <p className="text-xs text-muted-foreground">
                Test drives are labeled everywhere they appear and are excluded
                from storefront drive stats.
              </p>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            Drive dates cannot overlap with active or upcoming drives. Completed
            or deactivated drives do not block new ones.
          </p>

          {error && <p className="text-sm text-red-500">{error}</p>}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button type="button" onClick={handleSave} disabled={isPending}>
            {isCreating
              ? "Creating…"
              : isUpdating
                ? "Saving…"
                : mode === "create"
                  ? "Create drive"
                  : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
