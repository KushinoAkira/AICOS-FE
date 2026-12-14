# 01 — FE document inventory

## Requirements and business sources
- ../docs/AICOS_Report3_SRS.docx — December 2026 SRS; latest change 02/12/2026; actors, UC-01–65, FR appendix, NFR-01–40, business rules, screen list. DOCX tables were inspected.
- ../docs/Functional Requirement.md — compact catalog FR-01–69, UC mapping currently through UC-51.
- ../AICOS_Use_Case_Nghiep_Vu.xlsx, _v2.xlsx, _v3.xlsx, _v3_fixed.xlsx; ../AICOS_FR_NFR_BR_v3.docx, _v3_fixed.docx, ../AICOS_FR_NFR_BR_GapAnalysis_SeniorReview.docx, ../AICOS_BA_Review_Response.docx — requirements/use cases/business rules and review; versions not reconciled cell-by-cell.
- ../AICOS_Report1_Project_Introduction*.docx, ../AICOS_Report2_Project_Management_Plan*.docx, ../AICOS_Architecture_Diagram.png, ../AICOS_AI_Tech_Stack_Overview.xlsx, ../AICOS_Task_Direction_Plan.xlsx — background/architecture/planning.

## API, architecture, tests, security
- ../docs/api/API_DOCUMENTATION.md; docs/api-contract.md; docs/API_INTEGRATION.md — API overview, FE contracts and dated integration gaps.
- ../docs/architecture/{SYSTEM_ARCHITECTURE,DATABASE_DESIGN,AI_ARCHITECTURE}.md; ../docs/SYSTEM_DOCUMENTATION.md; ../docs/business/BUSINESS_WORKFLOWS.md; ../docs/Bussiness rule.md.
- ../docs/testing/{TESTING_DOCUMENTATION,TESTING_BE_MOBILE_DESKTOP_SLIDE,TESTING_DESKTOP_QUAY}.md; ../docs/security/SECURITY_ANALYSIS.md; SECURITY.md; .github/workflows/security.yml.

## FE design/UI/ops
- PRODUCT.md, DESIGN.md, docs/{PROPOSAL_V2_FE_REDESIGN,ui-audit,ui-open-issues,be-integration-gaps,ops,ai-hybrid-plan,AICOS_AI_Customer_Feedback_Knowledge_Base}.md; docs/baseline/aicos-fe-demo/*.md.
- src/imports/pasted_text/{aicos-design-spec,design-system-updates,motion-design-system,ai-chat-design}.md; src/i18n/{vi,en}.json; src/router/{pages,rbac}.ts; vitest.config.ts; e2e/playwright.config.ts; .github/workflows/{ci,deploy,docker,security}.yml.
- Root historical context: ../Handoff*.md, ../HANDOFF.md, ../Huong-dan-AI-AICOS.md, ../README-AI-Apriori-CRM.md.

## Discovery limits
No separate URS or standalone acceptance-criteria file was identified in scanned docs. Root workbook/docx variants and diagrams were inventoried but not fully transcribed. Latest SRS says UC-01–65 while compact FR uses UC-01–51; resolve baseline before sign-off.
