FROM golang:1.26-bookworm AS build
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
RUN CGO_ENABLED=0 go build -trimpath -o /api ./cmd/server
FROM scratch
COPY --from=build /api /api
USER 65532:65532
ENTRYPOINT ["/api"]
