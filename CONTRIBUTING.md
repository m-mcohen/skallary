# How to suggest a change to Skallary

Thank you for wanting to help. Skallary is a personal project, shared as is, so a
reply may take a while and not every suggestion will be accepted.

## Report a bug or suggest an idea

Open an issue on the **Issues** tab of this repository. Say what you did, what you
expected, and what happened.

Everything here is public. **Never include real account numbers, balances,
statements, screenshots of your own budget, or passwords.** Use the sample, which
has invented data, to show a problem.

## Send a code change

For anything larger than a small fix, please open an issue first, so you do not
spend time on a change that will not be accepted.

1. Fork this repository (the **Fork** button on GitHub). This makes your own copy.
2. Clone your copy, then create a branch for your change:
   `git switch -c short-name-of-change`
3. Make the change. [AGENTS.md](AGENTS.md) explains how to build the app, open the
   sample, and follow the code and database conventions.
4. Check it from the repository folder. In PowerShell:

   ```powershell
   $env:NODE_OPTIONS = "--no-experimental-webstorage"
   npm ci
   npm run typecheck
   npm test
   ```

   On a Mac or Linux:

   ```sh
   export NODE_OPTIONS=--no-experimental-webstorage
   npm ci
   npm run typecheck
   npm test
   ```

5. Push your branch to your copy and open a pull request against `main`. Say what
   changed, why, and how you checked it.

## What happens next

- Tests run on Windows, Mac and Linux. All three must pass before a change can be
  merged. On your first pull request they wait until the maintainer approves the run.
- The maintainer reads the change and may ask for edits, merge it, or decline it.

## License

Skallary is shared under the GNU Affero General Public License, version 3 or later
(see [LICENSE](LICENSE)). By sending a change, you agree that it is shared under
the same license, and that you have the right to share it.
