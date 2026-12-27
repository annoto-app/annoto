# Notes for the next release

A pull request that changes something people notice adds **one file here** and leaves `CHANGELOG.md` alone. When every
pull request wrote in the same lines of `CHANGELOG.md`, each merge put the other open ones in conflict, and each of
those needed a rebase and a new CI run.

Name the file after the branch, for example `calendar-look.md`. Write it as the changelog has it:

```markdown
### Fixed

- **The Calendar keeps your place** when you open a day and come back.
```

The headings are `Added`, `Changed`, `Fixed` and `Removed`. The release moves these files into `CHANGELOG.md` and
deletes them ([RELEASING.md](../RELEASING.md)).
