FROM node:22-alpine

WORKDIR /app

# Copy CRM server, reusable embed script, and frontend assets
COPY crm/ ./crm/
COPY index.html ./index.html
COPY assets/ ./assets/

ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=0.0.0.0
ENV DATABASE_PATH=/data/crm.sqlite

RUN mkdir -p /data && chown -R node:node /app /data
USER node

EXPOSE 3001
CMD ["node", "crm/server.mjs"]
