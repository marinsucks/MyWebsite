.DEFAULT_GOAL := dev

.PHONY: dev dev-setup dev-frontend dev-api

dev:
	@$(MAKE) -j2 dev-frontend dev-api

dev-setup:
	@npm --prefix frontend ci --no-audit --no-fund
	@npm --prefix api ci --no-audit --no-fund

dev-frontend:
	@npm --prefix frontend run dev

dev-api:
	@npm --prefix api run dev
