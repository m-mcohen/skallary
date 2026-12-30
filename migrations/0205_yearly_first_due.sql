-- The first month (YYYY-MM) a yearly bill is due, when the user gave one: a charge added before it is ever paid starts
-- there, not in the year it was typed in. Structure only: null means every year from the one the bill was added in.
ALTER TABLE yearly_bills ADD COLUMN first_due TEXT;
