import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import toast from 'react-hot-toast'
import { ArrowLeftIcon, CheckIcon } from '@heroicons/react/20/solid'
import { realtorApi } from '@/api/realtor'
import { PageHeader } from '@/components/shared/PageHeader'
import { ErrorState } from '@/components/shared/ErrorState'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card'
import { FormField, Input, Select, Textarea } from '@/components/ui/Input'
import { PageLoader } from '@/components/ui/Spinner'
import {
  CAMPAIGN_STATUSES,
  PROJECT_PROPERTY_TYPES,
  PROJECT_CONFIGURATIONS,
  PROJECT_POSSESSION_STATUSES,
} from '@/utils/constants'
import { applyServerErrors, getErrorMessage } from '@/utils/errors'
import { campaignSchema } from '@/utils/validators'
import { cn } from '@/utils/cn'

export const CampaignFormPage = () => {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [generalError, setGeneralError] = useState('')
  const [selectedTypes, setSelectedTypes] = useState([])
  const [selectedConfigs, setSelectedConfigs] = useState([])

  const { data: campaign, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['realtor', 'campaign', id],
    queryFn: async () => {
      const response = await realtorApi.campaigns.get(id)
      return response.data?.data
    },
    enabled: isEdit,
    retry: false,
  })

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(campaignSchema),
    defaultValues: {
      name: '',
      description: '',
      status: 'active',
      project_details: {
        project_name: '',
        location: '',
        city: '',
        min_price: '',
        max_price: '',
        possession_status: 'new_launch',
        rera_number: '',
      },
    },
  })

  useEffect(() => {
    if (campaign) {
      const details = campaign.project_details || {}
      setSelectedTypes(details.property_types || [])
      setSelectedConfigs(details.configurations || [])
      reset({
        name: campaign.name || '',
        description: campaign.description || '',
        status: campaign.status || 'active',
        project_details: {
          project_name: details.project_name || '',
          location: details.location || '',
          city: details.city || '',
          min_price: details.min_price || '',
          max_price: details.max_price || '',
          possession_status: details.possession_status || 'new_launch',
          rera_number: details.rera_number || '',
        },
      })
    }
  }, [campaign, reset])

  const togglePropertyType = (val) => {
    setSelectedTypes((prev) =>
      prev.includes(val) ? prev.filter((item) => item !== val) : [...prev, val],
    )
  }

  const toggleConfiguration = (val) => {
    setSelectedConfigs((prev) =>
      prev.includes(val) ? prev.filter((item) => item !== val) : [...prev, val],
    )
  }

  const mutation = useMutation({
    mutationFn: (values) =>
      isEdit ? realtorApi.campaigns.update(id, values) : realtorApi.campaigns.create(values),
    onSuccess: (response) => {
      toast.success(isEdit ? 'Campaign updated' : 'Campaign created')
      queryClient.invalidateQueries({ queryKey: ['realtor', 'campaigns'] })
      queryClient.invalidateQueries({ queryKey: ['realtor', 'dashboard'] })
      const saved = response.data?.data
      navigate(saved?.id ? `/realtor/campaigns/${saved.id}` : '/realtor/campaigns')
    },
    onError: (err) => {
      if (!applyServerErrors(err, setError, ['name', 'description', 'status'])) {
        setGeneralError(getErrorMessage(err, 'Could not save the campaign.'))
      }
    },
  })

  const onSubmit = (values) => {
    setGeneralError('')
    const payload = {
      name: values.name.trim(),
      description: values.description ? values.description.trim() : null,
      status: values.status,
      project_details: {
        ...(values.project_details || {}),
        property_types: selectedTypes,
        configurations: selectedConfigs,
      },
    }
    mutation.mutate(payload)
  }

  if (isEdit && isLoading) return <PageLoader />
  if (isEdit && isError) return <ErrorState error={error} onRetry={refetch} />

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Campaigns', to: '/realtor/campaigns' },
          { label: isEdit ? campaign?.name || 'Edit' : 'New campaign' },
        ]}
        title={isEdit ? 'Edit campaign' : 'Create a campaign'}
        description={
          isEdit
            ? 'Update your campaign objectives and project details.'
            : 'Set up your campaign and provide the key project information (Plots, Flats, Villas, etc.).'
        }
      />

      {generalError && (
        <Alert variant="danger" onDismiss={() => setGeneralError('')}>
          {generalError}
        </Alert>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
        {/* Card 1: Campaign Overview */}
        <Card className="border border-slate-200/80 shadow-sm">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 pb-4">
            <div>
              <CardTitle className="text-base font-semibold text-slate-900">
                1. Campaign Details
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                General campaign metadata and marketing channel status
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Campaign name" htmlFor="name" required error={errors.name?.message}>
                <Input
                  id="name"
                  placeholder="e.g. Skyline Residency Launch"
                  invalid={Boolean(errors.name)}
                  {...register('name')}
                />
              </FormField>

              <FormField label="Status" htmlFor="status" error={errors.status?.message}>
                <Select id="status" invalid={Boolean(errors.status)} {...register('status')}>
                  {CAMPAIGN_STATUSES.map((status) => (
                    <option key={status.value} value={status.value}>
                      {status.label}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>

            <FormField
              label="Description"
              htmlFor="description"
              error={errors.description?.message}
              hint="Optional context or target audience for your sales team."
            >
              <Textarea
                id="description"
                rows={3}
                placeholder="What is this campaign promoting? (e.g. 2 & 3 BHK premium apartments starting ₹65L)"
                invalid={Boolean(errors.description)}
                {...register('description')}
              />
            </FormField>
          </CardContent>
        </Card>

        {/* Card 2: Project Information (Plots, Flats, Villas, etc.) */}
        <Card className="border border-slate-200/80 shadow-sm">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 pb-4">
            <div>
              <CardTitle className="text-base font-semibold text-slate-900">
                2. Project Information
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Basic details about the project type (Plots, Flats, Villas), location, configurations & price range
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-5 pt-5">
            {/* Property Types Selectable Tiles */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
                Property / Project Type <span className="text-slate-400 font-normal lowercase">(select all that apply)</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {PROJECT_PROPERTY_TYPES.map((type) => {
                  const active = selectedTypes.includes(type.value)
                  return (
                    <button
                      key={type.value}
                      type="button"
                      onClick={() => togglePropertyType(type.value)}
                      className={cn(
                        'flex items-center justify-between p-3 rounded-xl border text-left transition text-sm font-medium cursor-pointer',
                        active
                          ? 'border-purple-600 bg-purple-50/70 text-purple-900 ring-1 ring-purple-600 shadow-2xs'
                          : 'border-slate-200 hover:border-slate-300 bg-white text-slate-700',
                      )}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className="text-lg">{type.icon}</span>
                        <span className="truncate">{type.label}</span>
                      </span>
                      {active && <CheckIcon className="h-4 w-4 text-purple-600 shrink-0" />}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Project Name & Possession Status */}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Project Name" htmlFor="project_name">
                <Input
                  id="project_name"
                  placeholder="e.g. Skyline Green Acres"
                  {...register('project_details.project_name')}
                />
              </FormField>

              <FormField label="Possession / Project Status" htmlFor="possession_status">
                <Select id="possession_status" {...register('project_details.possession_status')}>
                  {PROJECT_POSSESSION_STATUSES.map((status) => (
                    <option key={status.value} value={status.value}>
                      {status.label}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>

            {/* Configurations Offered */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
                Available Configurations
              </label>
              <div className="flex flex-wrap gap-2">
                {PROJECT_CONFIGURATIONS.map((cfg) => {
                  const active = selectedConfigs.includes(cfg)
                  return (
                    <button
                      key={cfg}
                      type="button"
                      onClick={() => toggleConfiguration(cfg)}
                      className={cn(
                        'px-3 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer',
                        active
                          ? 'border-purple-600 bg-purple-600 text-white shadow-2xs'
                          : 'border-slate-200 hover:border-slate-300 bg-white text-slate-700',
                      )}
                    >
                      {cfg}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Location & City */}
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Location / Area" htmlFor="project_location">
                <Input
                  id="project_location"
                  placeholder="e.g. Baner Road, Near Highway"
                  {...register('project_details.location')}
                />
              </FormField>

              <FormField label="City" htmlFor="project_city">
                <Input
                  id="project_city"
                  placeholder="e.g. Pune, Mumbai, Bengaluru"
                  {...register('project_details.city')}
                />
              </FormField>
            </div>

            {/* Price Range & RERA */}
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Min / Starting Price" htmlFor="min_price">
                <Input
                  id="min_price"
                  placeholder="e.g. ₹45 Lakhs"
                  {...register('project_details.min_price')}
                />
              </FormField>

              <FormField label="Max Price" htmlFor="max_price">
                <Input
                  id="max_price"
                  placeholder="e.g. ₹1.25 Cr"
                  {...register('project_details.max_price')}
                />
              </FormField>

              <FormField label="RERA Registration No." htmlFor="rera_number">
                <Input
                  id="rera_number"
                  placeholder="e.g. P52100012345"
                  {...register('project_details.rera_number')}
                />
              </FormField>
            </div>
          </CardContent>
        </Card>

        {/* Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate(-1)}
            disabled={mutation.isPending}
          >
            <ArrowLeftIcon className="h-4 w-4" />
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending} className="px-5">
            {isEdit ? 'Save changes' : 'Create campaign'}
          </Button>
        </div>
      </form>
    </div>
  )
}
