#!/bin/bash

echo "Testing the audit API endpoint..."

# Test with a working page from the allowlist
echo "Testing with devcabin.com..."
curl -X POST http://localhost:3000/api/audit \
  -H "Content-Type: application/json" \
  -d '{"url":"https://devcabin.com"}' \
  --no-buffer

echo -e "\n"

# Test with a non-allowed domain (should be blocked)
echo "Testing with non-allowed domain (should fail)..."
curl -X POST http://localhost:3000/api/audit \
  -H "Content-Type: application/json" \
  -d '{"url":"https://httpbin.org"}' \
  --no-buffer

echo -e "\n"

# Test with private IP (should be blocked)
echo "Testing with private IP (should fail)..."
curl -X POST http://localhost:3000/api/audit \
  -H "Content-Type: application/json" \
  -d '{"url":"http://192.168.1.1"}' \
  --no-buffer

echo -e "\n"
echo "Test completed."