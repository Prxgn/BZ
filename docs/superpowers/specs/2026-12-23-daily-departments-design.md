# Departments and sales tax on the daily close-out

Approved 23 Dec 2026.

## Why

The close-out has to balance, and the Tax report has to be right. Neither
could be: a sales line added on Daily was always taxed at the full rate,
Setup's tax classes did nothing there, and sales tax was missing from Total
in, so a day read Over by the tax unless somebody typed it on a line of
their own.

## What it does

- **Edit departments** (was Edit lines): each sales department has a name, a
  tax class and Remove. New ones are added with a class; ones Setup already
  has are added with a tap.
- One list. A department on Daily IS the one in Setup. Removing it from
  Daily leaves it in Setup and keeps its figures.
- **Sales tax** on the Total in side, worked out from each department's
  class and the store's rates, with a box to type the register's figure.
- Off until turned on, per store, and counted from the day it is turned on.
  A store that types its tax already would otherwise count it twice, and
  days already closed must not go out of balance.
- Tax, Report and Monthly read the same classes and the same tax.
- Lines from before this keep the taxed / not taxed they had until somebody
  picks a class.

## Approaches

1. **A real link from the line to the department** (chosen). One place holds
   the class. Costs one migration.
2. Match by name. No migration, but renaming breaks it, and publishing it
   would have changed stores' tax with nobody touching anything.
3. A second class on the line. Two lists that drift apart, which is the
   complaint.

## Limits

- The rates are today's. A day from before a rate change is worked out at
  the new rate, as the Tax report always has.
- Changing a class changes past days too, on the close-out and in reports.
