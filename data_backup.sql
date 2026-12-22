--
-- PostgreSQL database dump
--

\restrict 7SfheOhhonLZaVPdVSXRTjlpV54IHQCnlwjTk6WPb4avHXHaB5ufgCXzcItgUyl

-- Dumped from database version 18.4 (Ubuntu 18.4-0ubuntu0.26.04.1)
-- Dumped by pg_dump version 18.4 (Ubuntu 18.4-0ubuntu0.26.04.1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Data for Name: User; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."User" (id, name, email, password, "createdAt", role, "isVerified", "lockUntil", "loginAttempts", phone, status) FROM stdin;
1	Anshika	anshikatest@gmail.com	$2b$10$uB5ft263OboHaFE.eUljLOcYIRCCDDSM78zA7cKiHa/4auFFXP5/G	2026-08-03 11:32:08.649	user	f	\N	0	9876543211	t
\.


--
-- Data for Name: Address; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Address" (id, "userId", "fullName", "addressLine1", "addressLine2", city, state, country, "isDefault", "createdAt", "addressType", "alternateMobile", landmark, mobile, pincode) FROM stdin;
1	1	Anshika Bhadoria	123 MG Road	\N	Dadri	Uttar Pradesh	India	t	2026-08-03 11:38:13.521	Home	\N	\N	9876543210	203207
\.


--
-- Data for Name: Cart; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Cart" (id, "userId", "guestId", "totalAmount", "createdAt", "updatedAt") FROM stdin;
2	1	\N	0.000000000000000000000000000000	2026-08-03 11:32:08.689	2026-08-03 11:59:45.697
\.


--
-- Data for Name: Category; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Category" (id, name) FROM stdin;
1	Pre-Workout
2	ATP Booster
3	Muscle Hydration
4	Fat Burner
\.


--
-- Data for Name: Product; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Product" (id, name, description, price, "stockQuantity", "categoryId", "createdAt", cost2cost, discounted, featuredimg, flavours, "flipkartLink", "howToUse", images, "keyBenefits", "safetyInformation", seo, slug, title, "whatToAvoid", "whoShouldUse", whychooseus, "amazonLink") FROM stdin;
2	FATHER OF INSANE	Unfold your energy booster, tunnel vision or focus that supports your workout performance.	43.000000000000000000000000000000	0	1	2026-08-03 10:45:52.221	https://www.shaktitoolsandhardwarestore.com/products/father-of-insane-high-stim-pre-workout	41.200000000000000000000000000000	/Promolecules/fatherofinsane/father-of-insane-pre-workout.webp	[{"name": "Fruit Punch", "images": ["/Promolecules/fatherofinsane/fruit-punch-father-of-insane-pre-workout-35-Servings.webp"]}, {"name": "Blue Raspberry", "images": ["/Promolecules/fatherofinsane/blue-rasberry-father-of-insane-pre-workout-35-Servings.webp"]}]	https://www.flipkart.com/promolecules-father-insane-ultra-high-stim-5200mg-power-blend-70-serv-half-scoop-35-full-pre-workout/p/itmb96e27fc7e10d	["Mix 1/2 scoop with water 30 minutes before workout."]	["/Promolecules/fatherofinsane/frontside.webp", "/Promolecules/fatherofinsane/backside.webp", "/Promolecules/fatherofinsane/father-of-insane.webp", "/Promolecules/fatherofinsane/father-of-insane-supplement-facts.webp"]	["Helps to support workout energy.", "Supports mental focus.", "Boost muscle pumps.", "Improves endurance."]	["Keep out of reach of children.", "Do not exceed recommended dosage."]	{"og": {"type": "website", "image": "https://www.promolecules.co.in/promolecules-logo.webp", "title": "Father of Insane"}, "title": "Father of Insane Pre Workout | High Stim Pre Workout Supplement India | Promolecules", "author": "Promolecules™", "robots": "index, follow", "twitter": {"card": "summary_large_image", "title": "Father of Insane"}, "keywords": "father of insane, pre workout", "language": "English", "canonical": "https://www.promolecules.co.in/product/father-of-insane/", "publisher": "Promolecules™", "description": "Buy Father of Insane High Stim Pre Workout in India."}	father-of-insane	Extraordinary high stim pre-workout built for advance fitness enthusiasts, serious athletes, and gym trainers.	["Not recommended for beginners.", "Avoid if sensitive to stimulants."]	["Bodybuilders", "Serious athletes", "Advanced gym users"]	["No underdosed formulas.", "Built for advanced athletes.", "Designed for performance."]	https://www.amazon.in/Promolecules-Father-Performance-Supplement-Enthusiasts/dp/B0GM15FD9N?ref_=ast_sto_dp
1	WARFLEX	Advanced pre-workout formulated for serious fitness users.	43.000000000000000000000000000000	48	1	2026-08-01 13:14:03.548	\N	41.200000000000000000000000000000	\N	\N	\N	\N	\N	["Supports high workout energy", "Enhances focus"]	\N	\N	warflex	Warflex is a high-stim test booster pre-workout	\N	\N	\N	\N
\.


--
-- Data for Name: CartItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."CartItem" (id, "productId", quantity, "cartId", flavour, price, size) FROM stdin;
\.


--
-- Data for Name: Order; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Order" (id, "userId", "totalAmount", status, "createdAt", "addressId", "orderNumber", "paymentMethod", "paymentStatus", "shippingCost", subtotal, "updatedAt") FROM stdin;
1	1	181.400000000000000000000000000000	pending	2026-08-03 11:59:45.66	1	ORD583856424075	COD	pending	99.000000000000000000000000000000	82.400000000000010000000000000000	2026-08-03 11:59:45.66
\.


--
-- Data for Name: OrderItem; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."OrderItem" (id, "orderId", "productId", quantity, "priceAtPurchase", flavour, "productName", size) FROM stdin;
1	1	1	2	41.200000000000000000000000000000	Fruit-Punch	WARFLEX	35
\.


--
-- Data for Name: ProductFaq; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ProductFaq" (id, "productId", question, answer) FROM stdin;
1	1	What is Warflex?	Warflex is an advanced pre-workout.
2	2	What is Father of Insane?	It is a high stimulant pre workout.
3	2	Does it contain caffeine?	Yes, it contains multiple caffeine sources.
\.


--
-- Data for Name: ProductReview; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ProductReview" (id, "productId", name, country, des) FROM stdin;
1	1	Ryan Carter	USA	Great product for deadlifts.
\.


--
-- Data for Name: ProductServing; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ProductServing" (id, "productId", size, price) FROM stdin;
1	2	35	41.990000000000000000000000000000
2	2	65	59.990000000000000000000000000000
\.


--
-- Data for Name: ProductVariant; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."ProductVariant" (id, "productId", flavour, size, price, image) FROM stdin;
1	1	Fruit-Punch	35	41.990000000000000000000000000000	\N
2	2	Fruit-Punch	35	41.990000000000000000000000000000	/Promolecules/fatherofinsane/fruit-punch-father-of-insane-pre-workout-35-Servings.webp
3	2	Fruit-Punch	65	59.990000000000000000000000000000	/Promolecules/fatherofinsane/fruit-punch-father-of-insane-pre-workout-65-Servings.webp
\.


--
-- Data for Name: Wishlist; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public."Wishlist" (id, "userId", "guestId", "productId", "createdAt") FROM stdin;
1	1	\N	1	2026-08-03 11:24:41.203
\.


--
-- Data for Name: _prisma_migrations; Type: TABLE DATA; Schema: public; Owner: -
--

COPY public._prisma_migrations (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count) FROM stdin;
46ea17cc-7f0a-4f33-ac9c-c926c62bb9db	1fcceaa5e5520dcaa5ba61447410793b430865a58bdbb46f133d8a1c3a86a2e7	2026-07-31 14:47:05.18482+05:30	20260731091705_init	\N	\N	2026-07-31 14:47:05.11662+05:30	1
b999dc46-f1ca-4984-a28f-bb383535fe2c	f25833dc73cb30e4e62e664087989d3eefa9125f713800526401a5c40a536a06	2026-07-31 18:42:11.731558+05:30	20260731131211_add_product_details	\N	\N	2026-07-31 18:42:11.65002+05:30	1
ffa04fa1-58c9-498b-9190-9e6e47bb6f70	2e7b945e01ec50fdd06a5f0271aaaacf7cd706354ab237cbccff7bc2bd98f2be	2026-08-03 16:06:53.558053+05:30	20260803103653_add_amazon_link	\N	\N	2026-08-03 16:06:53.544008+05:30	1
a3829dd5-539f-4039-8df9-51b1b29ab70b	26b86cec8d6b726573de7d0352345e198bced349a88018cdb800763d8bd88740	2026-08-03 16:32:22.354921+05:30	20260803110222_add_cart_model	\N	\N	2026-08-03 16:32:22.307694+05:30	1
495b3045-e27f-43c3-a0ae-f5714bbe1436	25524a6422faa4e621296c10095a89e032e4ba0073e4283930d3dc14e354605e	2026-08-03 16:34:39.352216+05:30	20260803110439_add_user_role	\N	\N	2026-08-03 16:34:39.344218+05:30	1
58dfeb58-7610-4497-bf34-c80599e6ffd5	1212e1ea4af913fcd3f9c266eab40d4ef965ddfc171ab4752eebbbf510376cc6	2026-08-03 16:37:17.558512+05:30	20260803110717_add_user_security_fields	\N	\N	2026-08-03 16:37:17.538828+05:30	1
56886504-df46-4310-b2a3-c97c622ef06a	26bf418bdab1683feaf423724c883398260c8f23966f58ce2dbf5fb2d7d023b0	2026-08-03 16:43:19.537431+05:30	20260803111319_add_cart_model	\N	\N	2026-08-03 16:43:19.512792+05:30	1
20c926dd-c611-4b5d-8e99-7e9505b4a612	b77b5d4fbd748fa66be280b5ea86ba9c3fe2a139622f293cf1e326b99894300a	2026-08-03 16:52:45.136855+05:30	20260803112245_add_wishlist_model	\N	\N	2026-08-03 16:52:45.115509+05:30	1
d800f87e-8c73-4e99-8d10-d21cc0d019a7	5c75070ce0cd2d539f9cb16ff2aca7f39c96af2500de596adb78c014982c5ceb	2026-08-03 16:59:31.418808+05:30	20260803112931_add_address_model	\N	\N	2026-08-03 16:59:31.388381+05:30	1
82efeb61-ab1f-41e6-a73d-3a381b4a013e	dd9d57373731bbbcad89af5ccb20ac292094139b67a97dd2ee4fe8646d9969ae	2026-08-03 17:06:38.340793+05:30	20260803113638_add_address_model	\N	\N	2026-08-03 17:06:38.328629+05:30	1
952936c0-24aa-41d2-b9f0-7d9aeb47b8de	d221dd3b30dc4077a04a4c5563e570e0074c63af8a94cb2234a8558c3bcc7787	2026-08-03 17:18:38.568193+05:30	20260803114838_enhance_order_model	\N	\N	2026-08-03 17:18:38.540219+05:30	1
\.


--
-- Name: Address_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Address_id_seq"', 1, true);


--
-- Name: CartItem_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."CartItem_id_seq"', 2, true);


--
-- Name: Cart_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Cart_id_seq"', 2, true);


--
-- Name: Category_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Category_id_seq"', 4, true);


--
-- Name: OrderItem_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."OrderItem_id_seq"', 1, true);


--
-- Name: Order_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Order_id_seq"', 1, true);


--
-- Name: ProductFaq_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ProductFaq_id_seq"', 3, true);


--
-- Name: ProductReview_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ProductReview_id_seq"', 1, true);


--
-- Name: ProductServing_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ProductServing_id_seq"', 2, true);


--
-- Name: ProductVariant_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."ProductVariant_id_seq"', 3, true);


--
-- Name: Product_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Product_id_seq"', 2, true);


--
-- Name: User_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."User_id_seq"', 1, true);


--
-- Name: Wishlist_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public."Wishlist_id_seq"', 1, true);


--
-- PostgreSQL database dump complete
--

\unrestrict 7SfheOhhonLZaVPdVSXRTjlpV54IHQCnlwjTk6WPb4avHXHaB5ufgCXzcItgUyl

