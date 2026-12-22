# Optional blast-radius guardrails (remove on greenfield projects, or use folder globs like `lib/features/reset/**`)
# @scope: src/**
# @scope: tests/**
Feature: <short capability name>
  <One paragraph: who needs this and what observable outcome it gives them.>

  Rule: <business rule or invariant>

  Scenario: <concrete happy path>
    Given <exact starting state with concrete values>
    When <one user or system action>
    Then <concrete observable outcome>

  Scenario: <edge case or failure mode>
    Given <boundary or invalid input with concrete values>
    When <action>
    Then <exact error message, status code, or recovery behavior>
