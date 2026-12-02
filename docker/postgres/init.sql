-- Executed once, when the PostgreSQL volume is first initialised.
-- Creates the isolated database used by integration and end-to-end tests.
CREATE DATABASE clinicflow_test OWNER clinicflow;
